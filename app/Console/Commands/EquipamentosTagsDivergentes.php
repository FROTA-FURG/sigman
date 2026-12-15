<?php

namespace App\Console\Commands;

use App\Http\Controllers\EquipmentTagMigrationController;
use App\Models\Equipment;
use App\Models\Vessel;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('equipamentos:tags-divergentes')]
#[Description('Só lê: compara os tags do banco com a planilha nova (manifestos) e lista os equipamentos já migrados com tag diferente do atual')]
class EquipamentosTagsDivergentes extends Command
{
    public function handle(): int
    {
        foreach (array_keys(EquipmentTagMigrationController::MANIFESTS) as $tagEmbarcacao) {
            $vessel = Vessel::where('tag', $tagEmbarcacao)->first();
            if (! $vessel) {
                continue;
            }

            $linhas = collect(EquipmentTagMigrationController::carregarManifesto($tagEmbarcacao)['clean']);
            $porAntigo = $linhas->filter(fn ($l) => $l['tag_antigo'])->groupBy('tag_antigo');
            $tagsDaPlanilha = $linhas->pluck('tag_novo')->all();

            $equipamentos = Equipment::where('vessel_id', $vessel->id)->withCount('workOrders')->orderBy('tag_number')->get();
            $migrados = $equipamentos->whereNotNull('tag_antigo');

            $certos = 0;
            $divergentes = [];
            $semLinha = [];
            foreach ($migrados as $e) {
                $candidatas = $porAntigo->get($e->tag_antigo);
                if (in_array($e->tag_number, $tagsDaPlanilha, true)) {
                    $certos++;
                } elseif ($candidatas && $candidatas->count() === 1) {
                    $divergentes[] = [$e->tag_number, $candidatas->first()['tag_novo'], $e->name, $e->work_orders_count];
                } else {
                    $semLinha[] = [$e->tag_number, $e->tag_antigo, $e->name, $e->work_orders_count];
                }
            }

            $this->newLine();
            $this->info("== {$vessel->name} ({$tagEmbarcacao}): {$equipamentos->count()} equipamentos no banco, {$migrados->count()} migrados");
            $this->line("   migrados com o tag da planilha nova: {$certos}");
            $this->line('   migrados com tag DIFERENTE da planilha nova: '.count($divergentes));
            $this->line('   migrados sem linha correspondente na planilha: '.count($semLinha));
            $this->line('   ainda não migrados: '.$equipamentos->whereNull('tag_antigo')->count());

            if ($divergentes) {
                $this->table(['Tag hoje', 'Tag na planilha nova', 'Nome', 'OS'], $divergentes);
            }
            if ($semLinha) {
                $this->warn('   Sem linha na planilha (conferir à mão):');
                $this->table(['Tag hoje', 'Tag antigo', 'Nome', 'OS'], $semLinha);
            }
        }

        return self::SUCCESS;
    }
}
