<?php

namespace App\Services;

use App\Models\Equipment;
use App\Models\WorkOrder;
use App\Models\WorkOrderEvent;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Separa um equipamento que juntava os dois bordos ("...BB/BE") em dois:
 *
 *  - o registro original vira o BB (mantém id, histórico, imagem, solicitações e pontos de coleta de óleo);
 *  - nasce o BE, copiando os dados do original;
 *  - os dois guardam o tag combinado em tag_antigo e recebem o tag novo;
 *  - o ponto de coleta de óleo do lado BE (tag da planilha de óleo terminando em BE)
 *    passa para o equipamento BE; o do BB fica;
 *  - cada OS do equipamento é duplicada: a original vira "<nº>BB" (equipamento BB)
 *    e a cópia "<nº>BE" (equipamento BE), mesmo padrão já usado na Larus.
 *
 * `tagAntigo` (opcional) grava como tag antigo dos dois um valor diferente de $tagCombinado, para o
 * caso de o combinado ter sido criado já com tag novo e o tag legado ser outro.
 *
 * Também serve quando o equipamento combinado já passou pela tela de migração como UM
 * equipamento só (tag antigo = o combinado, tag atual = um tag novo qualquer): o registro
 * é retagueado para o BB e o BE nasce.
 *
 * Uso (php artisan tinker), sempre simulando antes:
 *
 *   $s = app(App\Services\EquipmentSideSplitter::class);
 *   $s->split('CM01-SPP-MCPBB/BE', 'CM01-CMA-SPP-MTP-01-CMB', 'CM01-CMA-SPP-MTA-02-CMB');                 // simula
 *   $s->split('CM01-SPP-MCPBB/BE', 'CM01-CMA-SPP-MTP-01-CMB', 'CM01-CMA-SPP-MTA-02-CMB', aplicar: true);  // grava
 *
 * Tudo numa transação: se algo falhar, nada fica pela metade. Na simulação a
 * transação é desfeita no fim, mas o resumo mostra exatamente o que aconteceria.
 */
class EquipmentSideSplitter
{
    public function split(
        string $tagCombinado,
        string $tagNovoBB,
        string $tagNovoBE,
        bool $aplicar = false,
        ?string $nomeBB = null,
        ?string $nomeBE = null,
        bool $copiarAtividades = false,
        ?string $tagAntigo = null,
    ): array {
        $combinados = Equipment::where('tag_number', $tagCombinado)->get();
        $jaVinculado = false;
        if ($combinados->isEmpty()) {
            // Já passou pela tela de migração como UM equipamento só (tag antigo = o combinado): refaz como BB + BE.
            $vinculados = Equipment::where('tag_antigo', $tagCombinado)->get();
            if ($vinculados->count() === 1) {
                $combinados = $vinculados;
                $jaVinculado = true;
            } elseif ($vinculados->count() > 1) {
                throw new InvalidArgumentException("\"{$tagCombinado}\" já foi separado: hoje são ".$vinculados->pluck('tag_number')->implode(' e ').'. Nada a fazer.');
            } else {
                throw new InvalidArgumentException("Nenhum equipamento com o tag \"{$tagCombinado}\" (nem com ele como tag antigo).");
            }
        }
        if ($combinados->count() > 1) {
            throw new InvalidArgumentException("Mais de um equipamento com o tag \"{$tagCombinado}\": resolva a duplicidade antes.");
        }

        /** @var Equipment $bb */
        $bb = $combinados->first();

        if (! preg_match('/BB\s*\/\s*BE/i', $tagCombinado) && ! preg_match('/BB\s*\/\s*BE/i', $bb->name)) {
            throw new InvalidArgumentException("\"{$tagCombinado}\" não parece um registro combinado BB/BE.");
        }
        if ($tagNovoBB === $tagNovoBE) {
            throw new InvalidArgumentException('Os tags novos do BB e do BE precisam ser diferentes.');
        }
        foreach ([$tagNovoBB, $tagNovoBE] as $tag) {
            if (Equipment::where('vessel_id', $bb->vessel_id)->where('tag_number', $tag)->where('id', '!=', $bb->id)->exists()) {
                throw new InvalidArgumentException("Já existe um equipamento com o tag \"{$tag}\" nesta embarcação.");
            }
        }

        $ordens = $bb->workOrders()->orderBy('created_at')->orderBy('os_number')->get();
        $colisoes = WorkOrder::whereIn('os_number', $ordens->flatMap(fn ($o) => [$o->os_number.'BB', $o->os_number.'BE']))->pluck('os_number');
        if ($colisoes->isNotEmpty()) {
            throw new InvalidArgumentException('Já existem OS com estes números: '.$colisoes->take(5)->implode(', ').'. Foi separado antes?');
        }

        $resumo = [
            'modo' => $aplicar ? 'APLICADO' : 'SIMULAÇÃO (nada foi gravado)',
            'combinado' => $tagCombinado,
            'situacao' => $jaVinculado
                ? "já estava vinculado a um único tag novo ({$bb->tag_number}); será refeito como BB e BE"
                : 'ainda com o tag combinado',
            'bb' => ['tag' => $tagNovoBB, 'nome' => $nomeBB ?? $this->nomeDoLado($bb->name, 'BB')],
            'be' => ['tag' => $tagNovoBE, 'nome' => $nomeBE ?? $this->nomeDoLado($bb->name, 'BE')],
            'os_duplicadas' => $ordens->count(),
            'atividades_copiadas' => 0,
            'componentes_copiados' => 0,
            'pontos_de_coleta_movidos_para_o_be' => 0,
            'ficam_no_bb' => [
                'pontos_de_coleta_de_oleo' => DB::table('oil_sampling_points')->where('equipment_id', $bb->id)->count(),
                'solicitacoes_de_servico' => DB::table('service_requests')->where('equipment_id', $bb->id)->count(),
                'equipamentos_filhos' => Equipment::where('parent_id', $bb->id)->count(),
                'atividades_nao_copiadas' => 0,
            ],
        ];

        DB::beginTransaction();
        try {
            // --- equipamentos ---------------------------------------------------
            $be = $bb->replicate(['tag_number', 'tag_antigo', 'name']);
            $be->fill(['tag_number' => $tagNovoBE, 'tag_antigo' => $tagAntigo ?? $tagCombinado, 'name' => $resumo['be']['nome']])->save();
            $bb->update(['tag_number' => $tagNovoBB, 'tag_antigo' => $tagAntigo ?? $tagCombinado, 'name' => $resumo['bb']['nome']]);

            // O ponto de coleta de óleo do lado BE (tag da planilha de óleo terminando em BE) é do BE.
            $resumo['pontos_de_coleta_movidos_para_o_be'] = DB::table('oil_sampling_points')
                ->where('equipment_id', $bb->id)
                ->where('sheet_tag', 'like', '%BE')
                ->update(['equipment_id' => $be->id]);
            $resumo['ficam_no_bb']['pontos_de_coleta_de_oleo'] = DB::table('oil_sampling_points')->where('equipment_id', $bb->id)->count();

            foreach ($bb->components()->get() as $componente) {
                $copia = $componente->replicate(['equipment_id', 'tag_number']);
                $copia->equipment_id = $be->id;
                $copia->tag_number = null; // o tag do componente é do original
                $copia->save();
                $resumo['componentes_copiados']++;
            }

            // --- OS: original -> ...BB, cópia -> ...BE ----------------------------
            $copias = []; // id da original => OS copiada (para refazer a cadeia de reprogramações)
            foreach ($ordens as $os) {
                $numeroOriginal = $os->os_number;

                $copia = $os->replicate(['os_number', 'equipment_id', 'tag_number', 'rescheduled_from_id']);
                $copia->forceFill([
                    'os_number' => $numeroOriginal.'BE',
                    'equipment_id' => $be->id,
                    'tag_number' => $tagNovoBE,
                    'created_at' => $os->created_at, // a data prevista é o created_at da OS
                    'updated_at' => $os->updated_at,
                ])->save();
                $copias[$os->id] = $copia;

                $os->update(['os_number' => $numeroOriginal.'BB', 'tag_number' => $tagNovoBB]);

                if ($os->activities()->exists()) {
                    if ($copiarAtividades) {
                        foreach ($os->activities as $atividade) {
                            $copiaAtividade = $atividade->replicate(['work_order_id']);
                            $copiaAtividade->work_order_id = $copia->id;
                            $copiaAtividade->save();
                            $resumo['atividades_copiadas']++;
                        }
                    } else {
                        $resumo['ficam_no_bb']['atividades_nao_copiadas'] += $os->activities()->count();
                    }
                }

                WorkOrderEvent::registrar($os, 'separacao_bb_be', ['de' => $numeroOriginal, 'para' => $numeroOriginal.'BB', 'nota' => "Registro combinado {$tagCombinado} separado em BB e BE.", 'relacionada' => $copia->id], null);
                WorkOrderEvent::registrar($copia, 'separacao_bb_be', ['de' => $numeroOriginal, 'para' => $numeroOriginal.'BE', 'nota' => "Cópia BE da OS {$numeroOriginal} (registro combinado {$tagCombinado} separado em BB e BE).", 'relacionada' => $os->id], null);
            }

            // A cadeia de reprogramações do BE aponta para as cópias do BE.
            foreach ($ordens as $os) {
                if ($os->rescheduled_from_id && isset($copias[$os->rescheduled_from_id])) {
                    $copias[$os->id]->update(['rescheduled_from_id' => $copias[$os->rescheduled_from_id]->id]);
                } elseif ($os->rescheduled_from_id) {
                    $copias[$os->id]->update(['rescheduled_from_id' => $os->rescheduled_from_id]);
                }
            }

            $aplicar ? DB::commit() : DB::rollBack();
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }

        return $resumo;
    }

    /** "Motor ... BB/BE - Scania" -> "Motor ... BB - Scania"; sem "BB/BE" no nome, acrescenta o lado no fim. */
    private function nomeDoLado(string $nome, string $lado): string
    {
        $novo = preg_replace('/BB\s*\/\s*BE/i', $lado, $nome, -1, $trocas);

        return $trocas > 0 ? trim($novo) : trim($nome).' '.$lado;
    }
}
