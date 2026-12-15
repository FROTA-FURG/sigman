<?php

use App\Models\Cruise;
use App\Models\CruiseLeg;
use App\Models\Role;
use App\Models\User;
use App\Models\Vessel;
use Inertia\Testing\AssertableInertia as Assert;

beforeEach(function () {
    $this->vessel = Vessel::create(['name' => 'Atlântico Sul', 'tag' => 'AS']);
    $this->engenheiro = User::factory()->create(); // factory cria como engineer
    $this->cruzeiro = Cruise::create(['vessel_id' => $this->vessel->id, 'name' => 'Cruzeiro 2026', 'year' => 2026]);
    $this->etapa = CruiseLeg::create([
        'vessel_id' => $this->vessel->id,
        'cruise_id' => $this->cruzeiro->id,
        'leg_number' => 1,
        'area' => 'Oceânico Sul',
        'starts_at' => '2026-09-21',
        'ends_at' => '2026-10-03',
        'embark_port' => 'RG',
        'disembark_port' => 'RG',
    ]);
});

$etapa2 = [
    'leg_number' => 2,
    'area' => '  Oceânico Sul ',
    'starts_at' => '2026-10-07',
    'ends_at' => '2026-10-18',
    'embark_port' => 'RG',
    'disembark_port' => 'Itajaí',
];

it('mostra as etapas na tela da embarcação', function () {
    $this->actingAs($this->engenheiro)
        ->get(route('vessels.show', $this->vessel->id))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('Vessels/VesselDetails')
            ->has('cruises', 1)
            ->where('cruises.0.name', 'Cruzeiro 2026')
            ->where('cruises.0.startsAt', '2026-09-21')   // do cruzeiro = primeira etapa
            ->where('cruises.0.endsAt', '2026-10-03')     // e última etapa
            ->has('cruises.0.legs', 1)
            ->where('cruises.0.legs.0.legNumber', 1)
            ->where('cruises.0.legs.0.startsAt', '2026-09-21')
            ->where('cruises.0.legs.0.endsAt', '2026-10-03')
            ->where('canEditCruisePlan', true));
});

it('cria, edita e exclui uma etapa', function () use ($etapa2) {
    $this->actingAs($this->engenheiro)
        ->post(route('cruise-legs.store', $this->cruzeiro->id), $etapa2)
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $nova = CruiseLeg::where('leg_number', 2)->first();
    expect($nova->area)->toBe('Oceânico Sul')
        ->and($nova->disembark_port)->toBe('Itajaí')
        ->and($nova->created_by)->toBe($this->engenheiro->id);

    $this->actingAs($this->engenheiro)
        ->put(route('cruise-legs.update', $nova->id), [...$etapa2, 'ends_at' => '2026-10-20', 'notes' => 'Troca de equipe'])
        ->assertSessionHasNoErrors();
    expect($nova->fresh()->ends_at->format('Y-m-d'))->toBe('2026-10-20')
        ->and($nova->fresh()->notes)->toBe('Troca de equipe');

    $this->actingAs($this->engenheiro)->delete(route('cruise-legs.destroy', $nova->id))->assertRedirect();
    expect(CruiseLeg::count())->toBe(1);
});

it('recusa etapa sobreposta, fim antes do início e número repetido no cruzeiro', function () use ($etapa2) {
    $this->actingAs($this->engenheiro)
        ->post(route('cruise-legs.store', $this->cruzeiro->id), [...$etapa2, 'starts_at' => '2026-10-01'])
        ->assertSessionHasErrors('starts_at');

    $this->actingAs($this->engenheiro)
        ->post(route('cruise-legs.store', $this->cruzeiro->id), [...$etapa2, 'ends_at' => '2026-10-01'])
        ->assertSessionHasErrors('ends_at');

    $this->actingAs($this->engenheiro)
        ->post(route('cruise-legs.store', $this->cruzeiro->id), [...$etapa2, 'leg_number' => 1])
        ->assertSessionHasErrors('leg_number');

    // Encostar (desembarca e embarca no mesmo dia) é permitido.
    $this->actingAs($this->engenheiro)
        ->post(route('cruise-legs.store', $this->cruzeiro->id), [...$etapa2, 'starts_at' => '2026-10-03'])
        ->assertSessionHasNoErrors();

    // Editar a própria etapa não conflita com ela mesma.
    $this->actingAs($this->engenheiro)
        ->put(route('cruise-legs.update', $this->etapa->id), [
            'leg_number' => 1, 'area' => 'Oceânico Sul', 'starts_at' => '2026-09-20', 'ends_at' => '2026-10-02',
            'embark_port' => 'RG', 'disembark_port' => 'RG',
        ])
        ->assertSessionHasNoErrors();
});

it('só a gestão edita; os demais apenas veem', function () use ($etapa2) {
    $estagiario = User::factory()->create(['role_id' => Role::firstOrCreate(['name' => 'intern'])->id]);

    $this->actingAs($estagiario)
        ->get(route('vessels.show', $this->vessel->id))
        ->assertInertia(fn (Assert $page) => $page->has('cruises.0.legs', 1)->where('canEditCruisePlan', false));

    $this->actingAs($estagiario)->post(route('cruise-legs.store', $this->cruzeiro->id), $etapa2)->assertForbidden();
    $this->actingAs($estagiario)->delete(route('cruise-legs.destroy', $this->etapa->id))->assertForbidden();
    expect(CruiseLeg::count())->toBe(1);
});

it('alimenta o calendário de OS com as etapas do banco', function () {
    expect(CruiseLeg::periodosPorEmbarcacao())->toBe([
        'AS' => [['inicio' => '2026-09-21', 'fim' => '2026-10-03', 'descricao' => 'Cruzeiro 2026 · Etapa 01 · Oceânico Sul']],
    ]);
});

it('cruza o plano de cruzeiro com o calendário de OS e o do equipamento', function () {
    $outra = Vessel::create(['name' => 'Lancha Larus', 'tag' => 'LL']);
    $equipamento = \App\Models\Equipment::create([
        'vessel_id' => $this->vessel->id,
        'tag_number' => 'AS01-SMP-MCA04',
        'name' => 'Motor auxiliar',
    ]);
    $periodo = [['inicio' => '2026-09-21', 'fim' => '2026-10-03', 'descricao' => 'Cruzeiro 2026 · Etapa 01 · Oceânico Sul']];

    $this->actingAs($this->engenheiro)
        ->get(route('work-orders.index'))
        ->assertInertia(fn (Assert $page) => $page
            ->where('cruisePlans.AS', $periodo)
            ->missing('cruisePlans.LL'));

    $this->actingAs($this->engenheiro)
        ->get(route('equipments.show', $equipamento->id))
        ->assertInertia(fn (Assert $page) => $page->where('cruisePeriods', $periodo));
});

it('registra quem criou e quem atualizou a etapa', function () {
    $outro = User::factory()->create(['nickname' => 'Letícia']);

    $this->actingAs($outro)
        ->put(route('cruise-legs.update', $this->etapa->id), [
            'leg_number' => 1, 'area' => 'Oceânico Sul', 'starts_at' => '2026-09-21', 'ends_at' => '2026-10-04',
            'embark_port' => 'RG', 'disembark_port' => 'RG',
        ])
        ->assertSessionHasNoErrors();

    expect($this->etapa->fresh()->updated_by)->toBe($outro->id);

    $this->actingAs($this->engenheiro)
        ->get(route('vessels.show', $this->vessel->id))
        ->assertInertia(fn (Assert $page) => $page->where('cruises.0.legs.0.updatedBy', 'Letícia'));
});

it('cria, edita e exclui um cruzeiro; nome único por embarcação', function () {
    $this->actingAs($this->engenheiro)
        ->post(route('cruises.store', $this->vessel->id), ['name' => '  Cruzeiro Verão 2027 ', 'year' => 2027, 'notes' => 'Operação costeira'])
        ->assertSessionHasNoErrors();
    $novo = Cruise::where('year', 2027)->firstOrFail();
    expect($novo->name)->toBe('Cruzeiro Verão 2027')
        ->and($novo->created_by)->toBe($this->engenheiro->id);

    $this->actingAs($this->engenheiro)->post(route('cruises.store', $this->vessel->id), ['name' => 'Cruzeiro 2026', 'year' => 2026])
        ->assertSessionHasErrors('name'); // já existe nesta embarcação

    // Outra embarcação pode ter o mesmo nome
    $outra = Vessel::create(['name' => 'Lancha Larus', 'tag' => 'LL']);
    $this->actingAs($this->engenheiro)->post(route('cruises.store', $outra->id), ['name' => 'Cruzeiro 2026', 'year' => 2026])->assertSessionHasNoErrors();

    $this->actingAs($this->engenheiro)->put(route('cruises.update', $novo->id), ['name' => 'Verão 2027', 'year' => 2027])->assertSessionHasNoErrors();
    expect($novo->fresh()->name)->toBe('Verão 2027')->and($novo->fresh()->updated_by)->toBe($this->engenheiro->id);

    // Excluir leva as etapas junto
    $this->actingAs($this->engenheiro)->delete(route('cruises.destroy', $this->cruzeiro->id))->assertRedirect();
    expect(Cruise::whereKey($this->cruzeiro->id)->exists())->toBeFalse()
        ->and(CruiseLeg::count())->toBe(0);
});

it('só a gestão mexe nos cruzeiros', function () {
    $estagiario = User::factory()->create(['role_id' => Role::firstOrCreate(['name' => 'intern'])->id]);

    $this->actingAs($estagiario)->post(route('cruises.store', $this->vessel->id), ['name' => 'X', 'year' => 2027])->assertForbidden();
    $this->actingAs($estagiario)->put(route('cruises.update', $this->cruzeiro->id), ['name' => 'Y', 'year' => 2026])->assertForbidden();
    $this->actingAs($estagiario)->delete(route('cruises.destroy', $this->cruzeiro->id))->assertForbidden();
    expect(Cruise::count())->toBe(1);
});

it('o nº da etapa é por cruzeiro e a etapa pode mudar de cruzeiro', function () {
    $verao = Cruise::create(['vessel_id' => $this->vessel->id, 'name' => 'Verão 2027', 'year' => 2027]);
    $etapaDoVerao = [
        'leg_number' => 1, 'area' => 'Costeiro Sul', 'starts_at' => '2027-01-10', 'ends_at' => '2027-01-20',
        'embark_port' => 'RG', 'disembark_port' => 'RG',
    ];

    // Etapa 01 também existe no outro cruzeiro (antes o nº era por ano)
    $this->actingAs($this->engenheiro)->post(route('cruise-legs.store', $verao->id), $etapaDoVerao)->assertSessionHasNoErrors();
    $nova = CruiseLeg::where('cruise_id', $verao->id)->firstOrFail();
    expect($nova->vessel_id)->toBe($this->vessel->id);

    // Mover para o cruzeiro que já tem Etapa 01: recusa; mudando o nº, aceita
    $this->actingAs($this->engenheiro)->put(route('cruise-legs.update', $nova->id), [...$etapaDoVerao, 'cruise_id' => $this->cruzeiro->id])->assertSessionHasErrors('leg_number');
    $this->actingAs($this->engenheiro)->put(route('cruise-legs.update', $nova->id), [...$etapaDoVerao, 'leg_number' => 2, 'cruise_id' => $this->cruzeiro->id])->assertSessionHasNoErrors();
    expect($nova->fresh()->cruise_id)->toBe($this->cruzeiro->id);

    // Cruzeiro de outra embarcação não vale
    $outra = Vessel::create(['name' => 'Lancha Larus', 'tag' => 'LL']);
    $deLa = Cruise::create(['vessel_id' => $outra->id, 'name' => 'Cruzeiro 2026', 'year' => 2026]);
    $this->actingAs($this->engenheiro)->put(route('cruise-legs.update', $nova->id), [...$etapaDoVerao, 'leg_number' => 3, 'cruise_id' => $deLa->id])->assertSessionHasErrors('cruise_id');
    expect($nova->fresh()->cruise_id)->toBe($this->cruzeiro->id);
});
