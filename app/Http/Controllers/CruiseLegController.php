<?php

namespace App\Http\Controllers;

use App\Models\Cruise;
use App\Models\CruiseLeg;
use App\Models\User;
use App\Models\Vessel;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Illuminate\Validation\Validator;

/**
 * CRUD das etapas de um cruzeiro (tela de detalhes da embarcação).
 * A leitura vem junto da página (VesselController::show); aqui só escrita.
 */
class CruiseLegController extends Controller
{
    /** Quem monta o plano de cruzeiro: a gestão (mesma trava de inativar OS). */
    public const EDITORES = ['dev', 'coordinator', 'engineer'];

    public static function podeEditar(?User $user): bool
    {
        return in_array($user?->role->name ?? null, self::EDITORES, true);
    }

    public function store(Request $request, Cruise $cruise)
    {
        $this->autorizar($request);
        $dados = $this->validar($request, $cruise->vessel, $cruise);

        $etapa = $cruise->legs()->create([
            ...$dados,
            'vessel_id' => $cruise->vessel_id,
            'created_by' => $request->user()->id,
            'updated_by' => $request->user()->id,
        ]);

        return back()->with('success', "{$this->nome($etapa)} cadastrada em {$cruise->name}.");
    }

    /** A etapa também pode mudar de cruzeiro (da mesma embarcação) pelo campo cruise_id. */
    public function update(Request $request, CruiseLeg $cruiseLeg)
    {
        $this->autorizar($request);
        $destino = $cruiseLeg->cruise;
        if ($request->filled('cruise_id') && $request->input('cruise_id') !== $cruiseLeg->cruise_id) {
            $destino = Cruise::where('vessel_id', $cruiseLeg->vessel_id)->find($request->input('cruise_id'));
            if (! $destino) {
                throw ValidationException::withMessages(['cruise_id' => 'Escolha um cruzeiro desta embarcação.']);
            }
        }

        $dados = $this->validar($request, $cruiseLeg->vessel, $destino, $cruiseLeg);
        $cruiseLeg->update([...$dados, 'cruise_id' => $destino->id, 'updated_by' => $request->user()->id]);

        return back()->with('success', "{$this->nome($cruiseLeg)} atualizada.");
    }

    public function destroy(Request $request, CruiseLeg $cruiseLeg)
    {
        $this->autorizar($request);
        $nome = $this->nome($cruiseLeg);
        $cruiseLeg->delete();

        return back()->with('success', "{$nome} excluída.");
    }

    private function autorizar(Request $request): void
    {
        if (! self::podeEditar($request->user())) {
            abort(403, 'Só dev, coordenador ou engenheiro editam o plano de cruzeiro.');
        }
    }

    private function nome(CruiseLeg $etapa): string
    {
        return sprintf('Etapa %02d', $etapa->leg_number);
    }

    /**
     * Além do formato, duas regras de negócio:
     *  - a embarcação não está em dois cruzeiros ao mesmo tempo: etapas não
     *    se sobrepõem (encostar é permitido -- desembarca e embarca no mesmo dia);
     *  - o nº da etapa não se repete dentro do mesmo cruzeiro.
     */
    private function validar(Request $request, Vessel $vessel, Cruise $cruise, ?CruiseLeg $atual = null): array
    {
        $dados = $request->validate([
            'leg_number' => 'required|integer|min:1|max:999',
            'area' => 'required|string|max:255',
            'starts_at' => 'required|date',
            'ends_at' => 'required|date|after_or_equal:starts_at',
            'embark_port' => 'required|string|max:255',
            'disembark_port' => 'required|string|max:255',
            'notes' => 'nullable|string|max:2000',
            'cruise_id' => 'nullable|string', // só na edição: mover a etapa de cruzeiro
        ], [
            'ends_at.after_or_equal' => 'O fim não pode ser antes do início.',
        ]);

        unset($dados['cruise_id']);
        foreach (['area', 'embark_port', 'disembark_port', 'notes'] as $campo) {
            $dados[$campo] = isset($dados[$campo]) ? (trim($dados[$campo]) ?: null) : null;
        }

        validator($dados)->after(function (Validator $v) use ($dados, $vessel, $cruise, $atual) {
            $outras = CruiseLeg::where('vessel_id', $vessel->id)
                ->when($atual, fn ($q) => $q->whereKeyNot($atual->id));

            $sobreposta = (clone $outras)
                ->whereDate('starts_at', '<', $dados['ends_at'])
                ->whereDate('ends_at', '>', $dados['starts_at'])
                ->orderBy('starts_at')
                ->first();
            if ($sobreposta) {
                $v->errors()->add('starts_at', sprintf(
                    'Sobrepõe a Etapa %02d (%s a %s).',
                    $sobreposta->leg_number,
                    $sobreposta->starts_at->format('d/m/Y'),
                    $sobreposta->ends_at->format('d/m/Y'),
                ));
            }

            $repetida = CruiseLeg::where('cruise_id', $cruise->id)
                ->when($atual, fn ($q) => $q->whereKeyNot($atual->id))
                ->where('leg_number', $dados['leg_number'])
                ->exists();
            if ($repetida) {
                $v->errors()->add('leg_number', sprintf('Já existe uma Etapa %02d em %s.', $dados['leg_number'], $cruise->name));
            }
        })->validate();

        return $dados;
    }
}
