<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/*
 * Cruzeiro passa a ser o agrupador: um cruzeiro tem 1 ou mais etapas
 * (Cruzeiro 2026 > Etapa 01, 02, 03...). As etapas que já existiam são
 * agrupadas por embarcação e ano de início ("Cruzeiro 2026"); depois dá para
 * mover etapas entre cruzeiros pela tela. As datas do cruzeiro não são
 * gravadas: saem da primeira e da última etapa.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cruises', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('vessel_id')->constrained('vessels')->cascadeOnDelete();
            $table->string('name', 120);
            $table->unsignedSmallInteger('year')->comment('Ano do plano; agrupa e ordena');
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['vessel_id', 'name']);
            $table->index(['vessel_id', 'year']);
        });

        Schema::table('cruise_legs', function (Blueprint $table) {
            $table->foreignUuid('cruise_id')->nullable()->after('vessel_id')->constrained('cruises')->cascadeOnDelete();
        });

        // Agrupa as etapas existentes: uma por embarcação + ano de início.
        $cruzeiros = [];
        foreach (DB::table('cruise_legs')->orderBy('starts_at')->get() as $etapa) {
            $ano = (int) substr((string) $etapa->starts_at, 0, 4);
            $chave = $etapa->vessel_id.'|'.$ano;

            if (! isset($cruzeiros[$chave])) {
                $cruzeiros[$chave] = (string) Str::uuid();
                DB::table('cruises')->insert([
                    'id' => $cruzeiros[$chave],
                    'vessel_id' => $etapa->vessel_id,
                    'name' => "Cruzeiro {$ano}",
                    'year' => $ano,
                    'created_by' => $etapa->created_by,
                    'updated_by' => $etapa->updated_by,
                    'created_at' => $etapa->created_at ?? now(),
                    'updated_at' => $etapa->updated_at ?? now(),
                ]);
            }

            DB::table('cruise_legs')->where('id', $etapa->id)->update(['cruise_id' => $cruzeiros[$chave]]);
        }

        // Toda etapa pertence a um cruzeiro.
        Schema::table('cruise_legs', function (Blueprint $table) {
            $table->uuid('cruise_id')->nullable(false)->change();
        });
    }

    public function down(): void
    {
        Schema::table('cruise_legs', function (Blueprint $table) {
            $table->dropConstrainedForeignId('cruise_id');
        });
        Schema::dropIfExists('cruises');
    }
};
