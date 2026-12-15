<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * Cruzeiro da embarcação: agrupa 1 ou mais etapas (CruiseLeg). As datas dele
 * não são gravadas -- vêm da primeira e da última etapa.
 */
class Cruise extends Model
{
    use HasUuids;

    protected $fillable = ['vessel_id', 'name', 'year', 'notes', 'created_by', 'updated_by'];

    protected $casts = ['year' => 'integer'];

    public function vessel()
    {
        return $this->belongsTo(Vessel::class);
    }

    public function legs()
    {
        return $this->hasMany(CruiseLeg::class)->orderBy('starts_at')->orderBy('leg_number');
    }

    public function creator()
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function updater()
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
