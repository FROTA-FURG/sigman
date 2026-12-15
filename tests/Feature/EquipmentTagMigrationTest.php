<?php

use App\Models\Equipment;
use App\Models\Role;
use App\Models\User;
use App\Models\Vessel;
use App\Models\WorkOrder;
use Inertia\Testing\AssertableInertia as Assert;

/*
 * Tela equipments/tag-migration: os manifestos vêm do git (src/ArvoreDeEquipamentos),
 * valem para as 3 embarcações e só o dev usa.
 */

beforeEach(function () {
    $this->dev = User::factory()->create(['role_id' => Role::firstOrCreate(['name' => 'dev'])->id]);
    $this->engenheiro = User::factory()->create();
    $this->vessels = [
        'AS' => Vessel::create(['name' => 'Atlântico Sul', 'tag' => 'AS']),
        'CM1' => Vessel::create(['name' => 'Ciências do Mar 1', 'tag' => 'CM1']),
        'LL' => Vessel::create(['name' => 'Lancha Larus', 'tag' => 'LL']),
    ];
});

it('abre as 3 embarcações com os manifestos do repositório', function () {
    foreach (['AS' => 'atlantico-sul', 'CM1' => 'cm1', 'LL' => 'larus'] as $tag => $arquivo) {
        $manifesto = json_decode(file_get_contents(base_path("src/ArvoreDeEquipamentos/{$arquivo}.json")), true);

        $this->actingAs($this->dev)->get(route('equipments.tag-migration', $tag))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Equipment/TagMigration')
                ->where('vessel.tag', $tag)
                ->where('totalLimpo', count($manifesto['clean']))
                ->has('pendentes', count($manifesto['clean']))   // banco vazio: tudo pendente
                ->has('vesselsDisponiveis', 3));
    }
});

it('só o dev acessa e embarcação sem manifesto dá 404', function () {
    $this->actingAs($this->engenheiro)->get(route('equipments.tag-migration', 'AS'))->assertForbidden();
    $this->actingAs($this->dev)->get('/equipments/tag-migration/XX')->assertNotFound();
});

it('equipamento já no tag novo (ex.: separado de BB/BE) sai das pendentes', function () {
    $manifesto = json_decode(file_get_contents(base_path('src/ArvoreDeEquipamentos/cm1.json')), true);
    $linha = collect($manifesto['clean'])->firstWhere('tag_novo', 'CM01-CMA-SPP-MTP-01-CMB');
    expect($linha)->not->toBeNull();

    Equipment::create(['vessel_id' => $this->vessels['CM1']->id, 'tag_number' => $linha['tag_novo'], 'tag_antigo' => 'CM01-SPP-MCPBB/BE', 'name' => 'Motor Principal BB']);

    $this->actingAs($this->dev)->get(route('equipments.tag-migration', 'CM1'))
        ->assertInertia(fn (Assert $page) => $page
            ->has('pendentes', count($manifesto['clean']) - 1)
            ->has('jaMigrados', 1));
});

it('vincular troca o tag e acompanha as OS; desfazer volta', function () {
    $manifesto = json_decode(file_get_contents(base_path('src/ArvoreDeEquipamentos/atlantico-sul.json')), true);
    $linha = collect($manifesto['clean'])->first(fn ($l) => $l['tag_antigo']);

    $eq = Equipment::create(['vessel_id' => $this->vessels['AS']->id, 'tag_number' => $linha['tag_antigo'], 'name' => $linha['equipamento']]);
    $os = WorkOrder::create([
        'os_number' => 'AS0001', 'equipment_id' => $eq->id, 'tag_number' => $linha['tag_antigo'], 'description' => 'Revisão',
        'maintenance_type' => 'preventive', 'priority' => 'medium', 'status' => 'open', 'created_at' => '2026-03-10',
    ]);

    $this->actingAs($this->dev)->post(route('equipments.tag-migration.vincular'), ['equipment_id' => $eq->id, 'tag_novo' => $linha['tag_novo']])->assertSessionHasNoErrors();
    expect($eq->fresh()->tag_number)->toBe($linha['tag_novo'])
        ->and($eq->fresh()->tag_antigo)->toBe($linha['tag_antigo'])
        ->and($os->fresh()->tag_number)->toBe($linha['tag_novo']);

    $this->actingAs($this->dev)->post(route('equipments.tag-migration.desfazer'), ['equipment_id' => $eq->id])->assertSessionHasNoErrors();
    expect($eq->fresh()->tag_number)->toBe($linha['tag_antigo'])->and($os->fresh()->tag_number)->toBe($linha['tag_antigo']);
});

it('o relatório aponta equipamento migrado com tag diferente da planilha nova (só lê)', function () {
    $manifesto = json_decode(file_get_contents(base_path('src/ArvoreDeEquipamentos/atlantico-sul.json')), true);
    $linha = collect($manifesto['clean'])->first(fn ($l) => $l['tag_antigo'] && ! ($l['tag_antigo_compartilhado'] ?? false));

    // Migrado na rodada antiga: tag atual é outro que não o da planilha nova
    $eq = Equipment::create(['vessel_id' => $this->vessels['AS']->id, 'tag_number' => 'AS-TAG-DA-RODADA-ANTIGA', 'tag_antigo' => $linha['tag_antigo'], 'name' => $linha['equipamento']]);

    $this->artisan('equipamentos:tags-divergentes')
        ->expectsOutputToContain('migrados com tag DIFERENTE da planilha nova: 1')
        ->assertSuccessful();

    expect($eq->fresh()->tag_number)->toBe('AS-TAG-DA-RODADA-ANTIGA'); // nada foi alterado
});
