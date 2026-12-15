<?php

use App\Models\Equipment;
use App\Models\Role;
use App\Models\User;
use App\Models\Vessel;
use App\Models\WorkOrder;
use App\Models\WorkOrderActivity;
use App\Services\EquipmentSideSplitter;
use Illuminate\Support\Facades\DB;

/*
 * Separação de um equipamento "BB/BE" em dois: registro original vira o BB,
 * nasce o BE, e as OS são duplicadas (…BB / …BE).
 */

beforeEach(function () {
    $this->vessel = Vessel::create(['name' => 'Ciências do Mar 1', 'tag' => 'CM1']);
    $this->combinado = Equipment::create([
        'vessel_id' => $this->vessel->id,
        'tag_number' => 'CM01-SPP-MCPBB/BE',
        'name' => 'Motor de Combustão Principal BB/BE - SCÂNIA - DI 13',
        'manufacturer' => 'Scania',
        'model' => 'DI 13',
    ]);

    $nova = fn (string $numero, array $extra = []) => WorkOrder::create([
        'os_number' => $numero, 'equipment_id' => $this->combinado->id, 'tag_number' => 'CM01-SPP-MCPBB/BE',
        'description' => 'Troca de óleo', 'maintenance_type' => 'preventive', 'priority' => 'medium', 'status' => 'open',
        'periodicity' => 'monthly', 'in_52_week_plan' => true, 'estimated_hours' => 2.5, 'created_at' => '2026-03-10', ...$extra,
    ]);
    $this->os1 = $nova('CM10001');
    $this->os2 = $nova('CM10002', ['created_at' => '2026-04-10', 'rescheduled_from_id' => $this->os1->id]); // cadeia 1 -> 2
    $this->os3 = $nova('CM10003', ['status' => 'completed', 'completed_at' => '2026-02-01 12:00:00']);
    WorkOrderActivity::create([
        'work_order_id' => $this->os3->id, 'responsible_user_id' => User::factory()->create()->id,
        'description' => 'Trocou o óleo', 'started_at' => '2026-02-01 09:00:00', 'completed_at' => '2026-02-01 11:00:00',
    ]);

    $this->separar = fn (bool $aplicar, array $extra = []) => app(EquipmentSideSplitter::class)
        ->split('CM01-SPP-MCPBB/BE', 'CM01-CMA-SPP-MTP-01-CMB', 'CM01-CMA-SPP-MTA-02-CMB', $aplicar, ...$extra);
});

it('a simulação mostra o resumo e não grava nada', function () {
    $resumo = ($this->separar)(false);

    expect($resumo['modo'])->toContain('SIMULAÇÃO')
        ->and($resumo['os_duplicadas'])->toBe(3)
        ->and($resumo['bb']['nome'])->toBe('Motor de Combustão Principal BB - SCÂNIA - DI 13')
        ->and($resumo['be']['nome'])->toBe('Motor de Combustão Principal BE - SCÂNIA - DI 13')
        ->and($resumo['ficam_no_bb']['atividades_nao_copiadas'])->toBe(1);
    expect(Equipment::count())->toBe(1)
        ->and(WorkOrder::count())->toBe(3)
        ->and($this->combinado->fresh()->tag_number)->toBe('CM01-SPP-MCPBB/BE')
        ->and(WorkOrder::where('os_number', 'CM10001')->exists())->toBeTrue();
});

it('separa em BB e BE, duplica as OS e renomeia com o sufixo', function () {
    ($this->separar)(true);

    $bb = $this->combinado->fresh();
    $be = Equipment::where('tag_number', 'CM01-CMA-SPP-MTA-02-CMB')->firstOrFail();

    expect($bb->tag_number)->toBe('CM01-CMA-SPP-MTP-01-CMB')
        ->and($bb->tag_antigo)->toBe('CM01-SPP-MCPBB/BE')
        ->and($be->tag_antigo)->toBe('CM01-SPP-MCPBB/BE')
        ->and($be->id)->not->toBe($bb->id)
        ->and([$be->manufacturer, $be->model, $be->vessel_id])->toBe(['Scania', 'DI 13', $this->vessel->id]);

    // 3 OS originais viram ...BB e ganham uma cópia ...BE
    expect(WorkOrder::count())->toBe(6)
        ->and($bb->workOrders()->orderBy('os_number')->pluck('os_number')->all())->toBe(['CM10001BB', 'CM10002BB', 'CM10003BB'])
        ->and($be->workOrders()->orderBy('os_number')->pluck('os_number')->all())->toBe(['CM10001BE', 'CM10002BE', 'CM10003BE'])
        ->and($bb->workOrders()->pluck('tag_number')->unique()->all())->toBe(['CM01-CMA-SPP-MTP-01-CMB'])
        ->and($be->workOrders()->pluck('tag_number')->unique()->all())->toBe(['CM01-CMA-SPP-MTA-02-CMB']);

    // A cópia é igual à original: data prevista, status, plano de 52, horas estimadas e conclusão
    $c1 = WorkOrder::where('os_number', 'CM10001BE')->first();
    $c3 = WorkOrder::where('os_number', 'CM10003BE')->first();
    expect($c1->created_at->toDateString())->toBe('2026-03-10')
        ->and($c1->in_52_week_plan)->toBeTrue()
        ->and((float) $c1->estimated_hours)->toBe(2.5)
        ->and($c3->status)->toBe('completed')
        ->and($c3->completed_at->toDateString())->toBe('2026-02-01');

    // A cadeia de reprogramação do BE aponta para as cópias do BE
    $c2 = WorkOrder::where('os_number', 'CM10002BE')->first();
    expect($c2->rescheduled_from_id)->toBe($c1->id)
        ->and(WorkOrder::where('os_number', 'CM10002BB')->first()->rescheduled_from_id)->toBe($this->os1->id);

    // Histórico nas duas pontas; atividades ficam só no BB por padrão
    expect($this->os1->fresh()->events->last()->only(['action', 'from_value', 'to_value']))->toBe(['action' => 'separacao_bb_be', 'from_value' => 'CM10001', 'to_value' => 'CM10001BB'])
        ->and($c1->events->last()->to_value)->toBe('CM10001BE')
        ->and(WorkOrderActivity::count())->toBe(1);
});

it('copia as atividades para o BE quando pedido', function () {
    $resumo = ($this->separar)(true, ['copiarAtividades' => true]);

    expect($resumo['atividades_copiadas'])->toBe(1)
        ->and(WorkOrderActivity::count())->toBe(2)
        ->and(WorkOrder::where('os_number', 'CM10003BE')->first()->activities()->count())->toBe(1);
});

it('não separa duas vezes nem sobre tag já usado', function () {
    ($this->separar)(true);

    expect(fn () => ($this->separar)(true))->toThrow(InvalidArgumentException::class, 'já foi separado');
    expect(WorkOrder::count())->toBe(6);

    // Tag novo já existente na embarcação
    $outro = Equipment::create(['vessel_id' => $this->vessel->id, 'tag_number' => 'CM01-SEE-MCABB/BE', 'name' => 'Motor Auxiliar BB/BE']);
    expect(fn () => app(EquipmentSideSplitter::class)->split('CM01-SEE-MCABB/BE', 'CM01-CMA-SPP-MTP-01-CMB', 'CM01-CMA-SEE-MTA-04-CMB', true))
        ->toThrow(InvalidArgumentException::class, 'Já existe um equipamento');
    expect($outro->fresh()->tag_number)->toBe('CM01-SEE-MCABB/BE');
});

it('recusa o que não é um registro combinado e nomes sem BB/BE ganham o sufixo', function () {
    Equipment::create(['vessel_id' => $this->vessel->id, 'tag_number' => 'CM01-SHI-UEH01', 'name' => 'Central hidráulica']);
    expect(fn () => app(EquipmentSideSplitter::class)->split('CM01-SHI-UEH01', 'A', 'B', true))
        ->toThrow(InvalidArgumentException::class, 'não parece um registro combinado');

    $guincho = Equipment::create(['vessel_id' => $this->vessel->id, 'tag_number' => 'CM01-SMC-GPEBB/BE', 'name' => 'Guincho de pesca N1GRD-H2.000-80']);
    $resumo = app(EquipmentSideSplitter::class)->split('CM01-SMC-GPEBB/BE', 'CM01-PPA-MOV-GBB-01-HID', 'CM01-PPA-MOV-GBE-01-HID', true);
    expect($resumo['bb']['nome'])->toBe('Guincho de pesca N1GRD-H2.000-80 BB')
        ->and($resumo['be']['nome'])->toBe('Guincho de pesca N1GRD-H2.000-80 BE')
        ->and($guincho->fresh()->name)->toBe('Guincho de pesca N1GRD-H2.000-80 BB');
});

it('a numeração das próximas OS segue normal depois do sufixo BB/BE', function () {
    ($this->separar)(true);

    $proximo = new ReflectionMethod(App\Services\WorkOrderService::class, 'proximoOsNumber');
    expect($proximo->invoke(app(App\Services\WorkOrderService::class), 'CM1'))->toBe('CM10004');
});

it('leva para o BE o ponto de coleta de óleo do lado BE e deixa o do BB', function () {
    foreach (['CMI-SPP-MCPBB' => 'Bb', 'CMI-SPP-MCPBE' => 'Be'] as $tag => $lado) {
        DB::table('oil_sampling_points')->insert([
            'id' => (string) Illuminate\Support\Str::uuid(), 'vessel_id' => $this->vessel->id, 'equipment_id' => $this->combinado->id,
            'sheet_key' => $tag, 'sheet_tag' => $tag, 'name' => "Motor Principal {$lado}", 'family' => 'motor',
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    $simulado = ($this->separar)(false);
    expect($simulado['pontos_de_coleta_movidos_para_o_be'])->toBe(1)
        ->and($simulado['ficam_no_bb']['pontos_de_coleta_de_oleo'])->toBe(1)
        ->and(DB::table('oil_sampling_points')->where('equipment_id', $this->combinado->id)->count())->toBe(2); // nada gravado

    ($this->separar)(true);
    $be = Equipment::where('tag_number', 'CM01-CMA-SPP-MTA-02-CMB')->first();
    expect(DB::table('oil_sampling_points')->where('equipment_id', $be->id)->value('sheet_tag'))->toBe('CMI-SPP-MCPBE')
        ->and(DB::table('oil_sampling_points')->where('equipment_id', $this->combinado->id)->value('sheet_tag'))->toBe('CMI-SPP-MCPBB');
});

it('refaz como BB e BE o combinado que já tinha sido vinculado a um único tag novo', function () {
    // Como na VPS: a tela de migração trocou o tag combinado por UM tag novo (da planilha antiga)
    $this->combinado->update(['tag_antigo' => 'CM01-SPP-MCPBB/BE', 'tag_number' => 'CM01-CMA-SPP-MTP-02-CMB']);
    WorkOrder::query()->update(['tag_number' => 'CM01-CMA-SPP-MTP-02-CMB']);

    $simulado = ($this->separar)(false);
    expect($simulado['situacao'])->toContain('já estava vinculado')->and($simulado['os_duplicadas'])->toBe(3);
    expect($this->combinado->fresh()->tag_number)->toBe('CM01-CMA-SPP-MTP-02-CMB'); // simulação não grava

    ($this->separar)(true);
    $bb = $this->combinado->fresh();
    $be = Equipment::where('tag_number', 'CM01-CMA-SPP-MTA-02-CMB')->firstOrFail();

    expect($bb->tag_number)->toBe('CM01-CMA-SPP-MTP-01-CMB')
        ->and($bb->tag_antigo)->toBe('CM01-SPP-MCPBB/BE')
        ->and($be->tag_antigo)->toBe('CM01-SPP-MCPBB/BE')
        ->and($bb->workOrders()->pluck('tag_number')->unique()->all())->toBe(['CM01-CMA-SPP-MTP-01-CMB'])
        ->and($bb->workOrders()->orderBy('os_number')->pluck('os_number')->all())->toBe(['CM10001BB', 'CM10002BB', 'CM10003BB'])
        ->and($be->workOrders()->count())->toBe(3);

    // Um segundo comando já não faz nada
    expect(fn () => ($this->separar)(true))->toThrow(InvalidArgumentException::class, 'já foi separado');
});

it('aceita que o BB mantenha o tag que já tinha', function () {
    $this->combinado->update(['tag_antigo' => 'CM01-SPP-MCPBB/BE', 'tag_number' => 'CM01-CMA-SPP-MTP-01-CMB']);

    ($this->separar)(true);
    expect($this->combinado->fresh()->tag_number)->toBe('CM01-CMA-SPP-MTP-01-CMB')
        ->and(Equipment::where('tag_number', 'CM01-CMA-SPP-MTA-02-CMB')->exists())->toBeTrue();
});

it('grava um tag antigo diferente do combinado quando informado', function () {
    // Como o guincho da AS na VPS: criado já com tag novo (da planilha antiga), sem tag antigo
    $this->combinado->update(['tag_number' => 'AS-PPA-MOV-GPE-01', 'name' => 'Guincho de pesca BB/BE']);

    $resumo = app(EquipmentSideSplitter::class)->split('AS-PPA-MOV-GPE-01', 'AS-PPA-MOV-GBB-01-HID', 'AS-PPA-MOV-GBE-01-HID', true, tagAntigo: 'AS01-SMC-GBB/BE');

    expect($resumo['bb']['nome'])->toBe('Guincho de pesca BB')
        ->and($this->combinado->fresh()->tag_antigo)->toBe('AS01-SMC-GBB/BE')
        ->and(Equipment::where('tag_number', 'AS-PPA-MOV-GBE-01-HID')->value('tag_antigo'))->toBe('AS01-SMC-GBB/BE');
});
