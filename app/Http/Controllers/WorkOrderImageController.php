<?php

namespace App\Http\Controllers;

use App\Models\WorkOrder;
use App\Models\WorkOrderEvent;
use App\Models\WorkOrderImage;
use App\Support\WorkOrderAccess;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Imagens da OS (até 5). Quem edita a OS anexa e remove -- e o terceiro, nas
 * OS da empresa dele. Quem vê a OS vê as imagens. O arquivo fica no disco
 * privado e só sai por file(), que confere a permissão.
 */
class WorkOrderImageController extends Controller
{
    private const LADO_MAXIMO = 1600;
    private const LADO_MINIATURA = 400;

    public function store(Request $request, string $id)
    {
        $os = WorkOrder::with('equipment')->findOrFail($id);
        abort_unless(WorkOrderAccess::podeAnexarImagens($request->user(), $os), 403, 'Você não pode anexar imagens nesta OS.');

        $request->validate([
            'imagens' => 'required|array|min:1|max:'.WorkOrderImage::MAXIMO_POR_OS,
            'imagens.*' => 'file|mimes:jpg,jpeg,png,webp|max:15360',
        ], [
            'imagens.*.mimes' => 'Envie imagens JPG, PNG ou WebP.',
            'imagens.*.max' => 'Cada imagem pode ter no máximo 15 MB.',
            'imagens.max' => 'Cada OS aceita até '.WorkOrderImage::MAXIMO_POR_OS.' imagens.',
        ]);

        $salvos = [];
        try {
            $criadas = DB::transaction(function () use ($request, $os, &$salvos) {
                // Trava a OS: dois envios ao mesmo tempo não passam juntos do limite.
                WorkOrder::whereKey($os->id)->lockForUpdate()->first();
                $existentes = WorkOrderImage::where('work_order_id', $os->id)->count();
                $arquivos = $request->file('imagens');
                $restam = WorkOrderImage::MAXIMO_POR_OS - $existentes;

                if (count($arquivos) > $restam) {
                    throw ValidationException::withMessages([
                        'imagens' => $restam > 0
                            ? "Cada OS aceita até ".WorkOrderImage::MAXIMO_POR_OS." imagens. Esta já tem {$existentes}: dá para enviar mais {$restam}."
                            : 'Esta OS já tem '.WorkOrderImage::MAXIMO_POR_OS.' imagens. Remova uma para enviar outra.',
                    ]);
                }

                $criadas = [];
                foreach ($arquivos as $arquivo) {
                    $proc = $this->processar($arquivo);
                    $base = "work-order-images/{$os->id}/".Str::uuid();
                    Storage::disk('local')->put("{$base}.jpg", $proc['principal']);
                    Storage::disk('local')->put("{$base}_mini.jpg", $proc['miniatura']);
                    array_push($salvos, "{$base}.jpg", "{$base}_mini.jpg");

                    $criadas[] = WorkOrderImage::create([
                        'work_order_id' => $os->id,
                        'path' => "{$base}.jpg",
                        'thumb_path' => "{$base}_mini.jpg",
                        'original_name' => Str::limit($arquivo->getClientOriginalName(), 250, ''),
                        'size_bytes' => strlen($proc['principal']),
                        'width' => $proc['largura'],
                        'height' => $proc['altura'],
                        'uploaded_by' => $request->user()->id,
                    ]);
                }

                return $criadas;
            });
        } catch (\Throwable $e) {
            Storage::disk('local')->delete($salvos); // nada de arquivo órfão se algo falhou
            throw $e;
        }

        $nomes = collect($criadas)->pluck('original_name')->implode(', ');
        WorkOrderEvent::registrar($os, 'imagem_adicionada', ['para' => (string) count($criadas), 'nota' => $nomes]);

        return back()->with('success', count($criadas) === 1 ? 'Imagem anexada à OS.' : count($criadas).' imagens anexadas à OS.');
    }

    /** Serve a imagem (ou a miniatura, com ?miniatura=1) para quem pode ver a OS. */
    public function file(Request $request, WorkOrderImage $image)
    {
        $os = $image->workOrder()->with('equipment')->firstOrFail();
        abort_unless(WorkOrderAccess::podeVerOs($request->user(), $os), 403);

        $caminho = $request->boolean('miniatura') ? $image->thumb_path : $image->path;
        abort_unless(Storage::disk('local')->exists($caminho), 404);

        return Storage::disk('local')->response($caminho, null, [
            'Content-Type' => 'image/jpeg',
            'Cache-Control' => 'private, max-age=86400',
        ]);
    }

    public function update(Request $request, WorkOrderImage $image)
    {
        $os = $image->workOrder()->with('equipment')->firstOrFail();
        abort_unless(WorkOrderAccess::podeAnexarImagens($request->user(), $os), 403);

        $validated = $request->validate(['legenda' => 'nullable|string|max:200']);
        $legenda = trim((string) ($validated['legenda'] ?? ''));
        $image->update(['caption' => $legenda === '' ? null : $legenda]);

        return back();
    }

    public function destroy(Request $request, WorkOrderImage $image)
    {
        $os = $image->workOrder()->with('equipment')->firstOrFail();
        abort_unless(WorkOrderAccess::podeAnexarImagens($request->user(), $os), 403, 'Você não pode remover imagens desta OS.');

        Storage::disk('local')->delete([$image->path, $image->thumb_path]);
        $image->delete();
        WorkOrderEvent::registrar($os, 'imagem_removida', ['nota' => $image->caption ?: $image->original_name]);

        return back()->with('success', 'Imagem removida da OS.');
    }

    /**
     * Lê a imagem, aplica a rotação do celular (EXIF), reduz para no máximo
     * 1600 px e gera a miniatura de 400 px -- as duas em JPEG.
     *
     * @return array{principal: string, miniatura: string, largura: int, altura: int}
     */
    private function processar(UploadedFile $arquivo): array
    {
        $img = @imagecreatefromstring((string) file_get_contents($arquivo->getRealPath()));
        if (! $img) {
            throw ValidationException::withMessages(['imagens' => "Não foi possível ler a imagem \"{$arquivo->getClientOriginalName()}\"."]);
        }

        if (function_exists('exif_read_data') && $arquivo->getMimeType() === 'image/jpeg') {
            $orientacao = (int) (@exif_read_data($arquivo->getRealPath())['Orientation'] ?? 1);
            $girada = match ($orientacao) {
                3 => imagerotate($img, 180, 0),
                6 => imagerotate($img, -90, 0),
                8 => imagerotate($img, 90, 0),
                default => null,
            };
            if ($girada) {
                imagedestroy($img);
                $img = $girada;
            }
        }

        $principal = $this->reduzir($img, self::LADO_MAXIMO);
        $miniatura = $this->reduzir($img, self::LADO_MINIATURA);
        imagedestroy($img);

        $dados = [
            'principal' => $this->jpeg($principal, 82),
            'miniatura' => $this->jpeg($miniatura, 75),
            'largura' => imagesx($principal),
            'altura' => imagesy($principal),
        ];
        imagedestroy($principal);
        imagedestroy($miniatura);

        return $dados;
    }

    private function reduzir(\GdImage $img, int $ladoMaximo): \GdImage
    {
        $largura = imagesx($img);
        $altura = imagesy($img);
        $escala = min(1, $ladoMaximo / max($largura, $altura));
        $novaLargura = max(1, (int) round($largura * $escala));
        $novaAltura = max(1, (int) round($altura * $escala));

        $destino = imagecreatetruecolor($novaLargura, $novaAltura);
        imagefill($destino, 0, 0, imagecolorallocate($destino, 255, 255, 255)); // PNG transparente fica com fundo branco
        imagecopyresampled($destino, $img, 0, 0, 0, 0, $novaLargura, $novaAltura, $largura, $altura);

        return $destino;
    }

    private function jpeg(\GdImage $img, int $qualidade): string
    {
        ob_start();
        imagejpeg($img, null, $qualidade);

        return (string) ob_get_clean();
    }
}
