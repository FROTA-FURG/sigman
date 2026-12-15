<?php

namespace App\Support;

use App\Models\User;
use App\Models\WorkOrder;

/**
 * Quem pode ver / editar / anexar imagens numa OS. Fonte única das regras
 * usadas pelo WorkOrderController e pelo WorkOrderImageController.
 */
class WorkOrderAccess
{
    public const GESTAO = ['dev', 'coordinator', 'engineer'];

    public static function cargo(?User $user): ?string
    {
        return $user?->role->name ?? null;
    }

    public static function ehGestao(?User $user): bool
    {
        return in_array(self::cargo($user), self::GESTAO, true);
    }

    public static function ehTerceiro(?User $user): bool
    {
        return self::cargo($user) === 'terceiro';
    }

    /** Gestão em qualquer OS; estagiário só na embarcação que acompanha. */
    public static function canEdit(?User $user, ?string $vesselId): bool
    {
        if (self::ehGestao($user)) {
            return true;
        }

        return self::cargo($user) === 'intern' && $vesselId !== null && $user->coversVessel($vesselId);
    }

    /** Gestão vê qualquer OS; os demais, só a da embarcação que acompanham (terceiro à parte). */
    public static function canView(?User $user, ?string $vesselId): bool
    {
        if (self::ehGestao($user)) {
            return true;
        }

        return $user !== null && $vesselId !== null && $user->coversVessel($vesselId);
    }

    /** Terceiro: só as OS da própria empresa. */
    public static function terceiroDaOs(?User $user, WorkOrder $os): bool
    {
        return self::ehTerceiro($user) && $os->third_party_id !== null && $os->third_party_id === $user->third_party_id;
    }

    public static function podeVerOs(?User $user, WorkOrder $os): bool
    {
        return self::ehTerceiro($user)
            ? self::terceiroDaOs($user, $os)
            : self::canView($user, $os->equipment?->vessel_id);
    }

    /** Anexar/remover imagens: quem edita a OS e o terceiro nas OS da empresa dele. */
    public static function podeAnexarImagens(?User $user, WorkOrder $os): bool
    {
        return self::canEdit($user, $os->equipment?->vessel_id) || self::terceiroDaOs($user, $os);
    }
}
