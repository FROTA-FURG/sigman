<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** Imagem anexada a uma OS (ver migration create_work_order_images_table). */
class WorkOrderImage extends Model
{
    use HasUuids;

    /** Limite por OS. */
    public const MAXIMO_POR_OS = 5;

    protected $fillable = [
        'work_order_id', 'path', 'thumb_path', 'original_name', 'size_bytes', 'width', 'height', 'caption', 'uploaded_by',
    ];

    // O caminho no disco não vai para a tela: a imagem sai pela rota que confere a permissão.
    protected $hidden = ['path', 'thumb_path'];

    public function workOrder()
    {
        return $this->belongsTo(WorkOrder::class);
    }

    public function uploader()
    {
        return $this->belongsTo(User::class, 'uploaded_by')->withTrashed();
    }
}
