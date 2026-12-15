<?php

use App\Models\Equipment;
use App\Models\Role;
use App\Models\ThirdParty;
use App\Models\User;
use App\Models\Vessel;
use App\Models\WorkOrder;
use App\Models\WorkOrderImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;

/*
 * Imagens da OS: até 5, reduzidas no servidor, servidas só para quem pode
 * ver a OS; quem edita anexa/remove, e o terceiro nas OS da empresa dele.
 */

beforeEach(function () {
    Storage::fake('local');
    Notification::fake();
    Mail::fake();

    $papel = fn ($nome) => Role::firstOrCreate(['name' => $nome])->id;
    $this->as = Vessel::create(['name' => 'Atlântico Sul', 'tag' => 'AS']);
    $this->cm1 = Vessel::create(['name' => 'Ciências do Mar 1', 'tag' => 'CM1']);
    $this->empresa = ThirdParty::create(['razao_social' => 'Oficina Naval Ltda', 'cnpj' => '12.345.678/0001-90']);
    $this->outraEmpresa = ThirdParty::create(['razao_social' => 'Outra Ltda', 'cnpj' => '98.765.432/0001-10']);

    $eq = Equipment::create(['vessel_id' => $this->as->id, 'tag_number' => 'AS01-SPP-MCP01', 'name' => 'Motor principal']);
    $this->os = WorkOrder::create([
        'os_number' => 'AS0001', 'equipment_id' => $eq->id, 'description' => 'Troca de óleo', 'maintenance_type' => 'preventive',
        'priority' => 'medium', 'status' => 'open', 'third_party_id' => $this->empresa->id, 'created_at' => '2026-03-10',
    ]);

    $this->engenheiro = User::factory()->create();
    $this->estagiarioAS = User::factory()->create(['role_id' => $papel('intern'), 'vessel_id' => $this->as->id]);
    $this->estagiarioCM1 = User::factory()->create(['role_id' => $papel('intern'), 'vessel_id' => $this->cm1->id]);
    $this->terceiro = User::factory()->create(['role_id' => $papel('terceiro'), 'third_party_id' => $this->empresa->id]);
    $this->terceiroOutro = User::factory()->create(['role_id' => $papel('terceiro'), 'third_party_id' => $this->outraEmpresa->id]);
});

it('anexa imagens reduzidas, com miniatura, e registra no histórico', function () {
    $this->actingAs($this->estagiarioAS)
        ->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('casco.png', 3200, 1600)]])
        ->assertSessionHasNoErrors();

    $img = WorkOrderImage::firstOrFail();
    expect([$img->width, $img->height])->toBe([1600, 800])
        ->and($img->original_name)->toBe('casco.png')
        ->and($img->uploaded_by)->toBe($this->estagiarioAS->id)
        ->and($this->os->fresh()->events->last()->only(['action', 'note']))->toBe(['action' => 'imagem_adicionada', 'note' => 'casco.png']);
    Storage::disk('local')->assertExists([$img->path, $img->thumb_path]);
    expect(getimagesizefromstring(Storage::disk('local')->get($img->thumb_path))[0])->toBe(400);

    // Quem vê a OS baixa a imagem; o caminho no disco não vai para a tela
    $this->actingAs($this->engenheiro)->get(route('work-orders.images.file', $img->id))->assertOk()->assertHeader('Content-Type', 'image/jpeg');
    $this->actingAs($this->engenheiro)->get(route('work-orders.show', $this->os->id))
        ->assertInertia(fn ($page) => $page->where('workOrder.images.0.id', $img->id)->missing('workOrder.images.0.path')->where('podeAnexarImagens', true));
});

it('aceita no máximo 5 imagens por OS', function () {
    $quatro = collect(range(1, 4))->map(fn ($i) => UploadedFile::fake()->image("f{$i}.jpg", 100, 100))->all();
    $this->actingAs($this->engenheiro)->post(route('work-orders.images.store', $this->os->id), ['imagens' => $quatro])->assertSessionHasNoErrors();

    $this->actingAs($this->engenheiro)
        ->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('a.jpg'), UploadedFile::fake()->image('b.jpg')]])
        ->assertSessionHasErrors('imagens');
    expect(WorkOrderImage::count())->toBe(4);

    $this->actingAs($this->engenheiro)->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('e.jpg')]])->assertSessionHasNoErrors();
    $this->actingAs($this->engenheiro)->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('f.jpg')]])->assertSessionHasErrors('imagens');
    expect(WorkOrderImage::count())->toBe(5);

    $this->actingAs($this->engenheiro)
        ->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->create('laudo.pdf', 10, 'application/pdf')]])
        ->assertSessionHasErrors('imagens.0');
});

it('respeita quem pode ver, anexar e remover', function () {
    $this->actingAs($this->engenheiro)->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('x.jpg')]]);
    $img = WorkOrderImage::firstOrFail();

    // Estagiário de outra embarcação: nem vê, nem anexa
    $this->actingAs($this->estagiarioCM1)->get(route('work-orders.images.file', $img->id))->assertForbidden();
    $this->actingAs($this->estagiarioCM1)->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('y.jpg')]])->assertForbidden();

    // Terceiro da empresa da OS anexa e vê; o de outra empresa, não
    $this->actingAs($this->terceiro)->post(route('work-orders.images.store', $this->os->id), ['imagens' => [UploadedFile::fake()->image('servico.jpg')]])->assertSessionHasNoErrors();
    $this->actingAs($this->terceiro)->get(route('work-orders.images.file', $img->id))->assertOk();
    $this->actingAs($this->terceiroOutro)->get(route('work-orders.images.file', $img->id))->assertForbidden();
    $this->actingAs($this->terceiroOutro)->delete(route('work-orders.images.destroy', $img->id))->assertForbidden();

    // Legenda e remoção (arquivos somem do disco e fica no histórico)
    $this->actingAs($this->estagiarioAS)->patch(route('work-orders.images.update', $img->id), ['legenda' => 'Antes da troca'])->assertSessionHasNoErrors();
    expect($img->fresh()->caption)->toBe('Antes da troca');
    $this->actingAs($this->estagiarioAS)->delete(route('work-orders.images.destroy', $img->id))->assertRedirect();
    expect(WorkOrderImage::whereKey($img->id)->exists())->toBeFalse()
        ->and($this->os->fresh()->events->last()->only(['action', 'note']))->toBe(['action' => 'imagem_removida', 'note' => 'Antes da troca']);
    Storage::disk('local')->assertMissing([$img->path, $img->thumb_path]);
});
