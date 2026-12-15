<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Histórico da OS: o evento passa a apontar para a outra OS envolvida
 * (inativou -> a nova; "criada pela reprogramação" -> a antiga), para a
 * tela abrir essa OS num clique. Os eventos já gravados guardavam só o
 * número em texto; o backfill acha a OS pelo número (único).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('work_order_events', function (Blueprint $table) {
            $table->foreignUuid('related_work_order_id')->nullable()->after('note')->constrained('work_orders')->nullOnDelete();
        });

        $eventos = DB::table('work_order_events')
            ->whereIn('action', ['inativacao', 'reagendamento', 'reprogramada_de'])
            ->get(['id', 'action', 'from_value', 'to_value']);

        foreach ($eventos as $ev) {
            // inativacao/reagendamento: to_value = "AS0118 · 23/11/2027"; reprogramada_de: from_value = "AS0033"
            $numero = $ev->action === 'reprogramada_de'
                ? $ev->from_value
                : trim(explode('·', (string) $ev->to_value)[0]);

            if (! $numero) {
                continue;
            }

            $id = DB::table('work_orders')->where('os_number', $numero)->value('id');
            if ($id) {
                DB::table('work_order_events')->where('id', $ev->id)->update(['related_work_order_id' => $id]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('work_order_events', function (Blueprint $table) {
            $table->dropConstrainedForeignId('related_work_order_id');
        });
    }
};
