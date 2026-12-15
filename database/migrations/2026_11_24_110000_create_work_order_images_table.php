<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Imagens da OS (até 5 por OS, regra conferida no servidor). Ficam no disco
 * privado e são servidas por rota que confere quem pode ver a OS. O arquivo
 * é reduzido no envio (foto de celular chega a 8 MB) e ganha uma miniatura.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('work_order_images', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('work_order_id')->constrained('work_orders')->cascadeOnDelete();
            $table->string('path');                   // imagem reduzida (máx. 1600 px)
            $table->string('thumb_path');             // miniatura (máx. 400 px)
            $table->string('original_name');
            $table->unsignedInteger('size_bytes');    // tamanho já reduzido
            $table->unsignedSmallInteger('width');
            $table->unsignedSmallInteger('height');
            $table->string('caption', 200)->nullable();
            $table->foreignUuid('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['work_order_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('work_order_images');
    }
};
