import React, { useMemo, useState } from 'react';
import { FILTROS_VAZIOS, passaFiltros } from '../lib/os';
import MaintenanceYearCalendar from '@/Components/MaintenanceYearCalendar';
import CreateExecutionWindowModal from './CreateExecutionWindowModal';
import { ehDevOuTI, ehEstagiario } from '@/utils/roles';

/**
 * Calendário anual por embarcação. O filtro global de "Embarcação" (barra
 * de Filtros, compartilhado com Planejamento/Andamento/Métricas) já
 * escolhe uma; se estiver em "Todas", pede pra escolher aqui dentro, já
 * que misturar a manutenção de mais de um navio no mesmo grid de dias não
 * ajuda em nada -- perde-se justamente qual embarcação é cada bolinha.
 */
export default function FleetCalendar({
    workOrders: workOrdersDaUsuario = [],
    osOutrasEmbarcacoes = [],
    equipments = [],
    cruisePlans = {},
    filtros = FILTROS_VAZIOS,
    currentUser,
}) {
    const isTI = ehDevOuTI(currentUser);
    const isEstagiario = ehEstagiario(currentUser);
    // O calendário é de visualização: quem responde pela frota, o TI e o
    // estagiário (mesmo sem estar lotado) veem todas as embarcações. Os demais
    // só a própria.
    const isGlobalViewer = Boolean(currentUser?.has_fleet_access) || isTI || isEstagiario;
    const verFrotaToda = Boolean(currentUser?.has_fleet_access) || isTI;

    // Do estagiário: as da embarcação dele por inteiro + as das outras, enxutas.
    const workOrders = useMemo(() => [...workOrdersDaUsuario, ...osOutrasEmbarcacoes], [workOrdersDaUsuario, osOutrasEmbarcacoes]);
    const idsAbriveis = useMemo(() => new Set(workOrdersDaUsuario.map(o => o.id)), [workOrdersDaUsuario]);
    const podeAbrirOs = (os) => idsAbriveis.has(os.id);

    const availableVessels = useMemo(() => {
        const mapa = new Map(); // tag -> { tag, name, vesselId }
        for (const os of workOrders) {
            const eq = equipments.find(e => e.id === os.equipment_id) || os.equipment;
            const v = eq?.vessel;
            if (v?.tag && !mapa.has(v.tag)) {
                mapa.set(v.tag, { tag: v.tag, name: v.name || v.tag, vesselId: eq?.vessel_id ?? v.id });
            }
        }
        let lista = [...mapa.values()].sort((a, b) => a.tag.localeCompare(b.tag));
        if (!isGlobalViewer) {
            lista = lista.filter(v => String(v.vesselId) === String(currentUser?.vessel_id));
        }
        // Embarcações marcadas na barra de Filtros limitam a escolha aqui.
        if (filtros.embarcacoes?.length) lista = lista.filter(v => filtros.embarcacoes.includes(v.tag));
        return lista;
    }, [workOrders, equipments, isGlobalViewer, currentUser, filtros.embarcacoes]);

    const [selfSelectedTag, setSelfSelectedTag] = useState('');
    const [isCreateOpen, setIsCreateOpen] = useState(false);

    // O calendário mostra uma embarcação por vez: a escolhida aqui dentro,
    // ou a única disponível (uma só marcada nos Filtros, ou quem não vê a frota).
    const tagValida = availableVessels.some(v => v.tag === selfSelectedTag) ? selfSelectedTag : '';
    const selectedTag = tagValida || (availableVessels.length === 1 ? availableVessels[0].tag : '');
    // A embarcação já é escolhida acima; os demais filtros valem nas OS.
    const outrosFiltros = useMemo(() => ({ ...filtros, embarcacoes: [] }), [filtros]);
    const selectedVessel = availableVessels.find(v => v.tag === selectedTag);

    // Criar janela de execução: o estagiário só na embarcação dele (o servidor também confere).
    const podeCriarJanela = Boolean(selectedVessel) && (!isEstagiario || verFrotaToda
        || String(selectedVessel.vesselId) === String(currentUser?.vessel_id));

    const filteredWorkOrders = useMemo(() => {
        if (!selectedTag) return [];

        return workOrders.filter(os => {
            const eq = equipments.find(e => e.id === os.equipment_id) || os.equipment;
            const vesselTag = eq?.vessel?.tag;
            const eqVesselId = eq?.vessel_id ?? eq?.vessel?.id;

            if (vesselTag !== selectedTag) return false;

            if (!isGlobalViewer) {
                const userVesselId = currentUser?.vessel_id;
                if (!userVesselId || String(eqVesselId) !== String(userVesselId)) return false;
            }

            if (!passaFiltros(os, outrosFiltros)) return false;

            return true;
        });
    }, [workOrders, equipments, selectedTag, outrosFiltros, isGlobalViewer, currentUser]);

    if (availableVessels.length === 0) {
        return (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-700 p-10 text-center text-sm text-slate-500">
                Nenhuma embarcação disponível para visualizar.
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4">
            <CreateExecutionWindowModal
                isOpen={isCreateOpen}
                onClose={() => setIsCreateOpen(false)}
                vessel={selectedVessel}
                workOrders={workOrders}
                cruisePeriods={selectedTag ? (cruisePlans[selectedTag] || []) : []}
            />

            <div className="flex items-center justify-between gap-3">
                {availableVessels.length > 1 ? (
                    <div className="flex items-center gap-3">
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">Embarcação</label>
                        <select
                            value={tagValida}
                            onChange={(e) => setSelfSelectedTag(e.target.value)}
                            className="rounded-lg border border-slate-700 bg-slate-800 py-2 pl-3 pr-8 text-sm font-medium text-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                        >
                            <option value="">Selecione...</option>
                            {availableVessels.map(v => <option key={v.tag} value={v.tag}>{v.name}</option>)}
                        </select>
                    </div>
                ) : <span />}

                {selectedVessel && !podeCriarJanela && (
                    <span className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs text-slate-400" title="O estagiário cria janela de execução só na própria embarcação">
                        Somente visualização
                    </span>
                )}
                {podeCriarJanela && (
                    <button
                        onClick={() => setIsCreateOpen(true)}
                        className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-500"
                    >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                        Criar Janela de Execução
                    </button>
                )}
            </div>

            {selectedVessel ? (
                <MaintenanceYearCalendar
                    workOrders={filteredWorkOrders}
                    emptyLabel={`Nenhuma OS registrada para ${selectedVessel.name}`}
                    cruisePeriods={cruisePlans[selectedTag] || []}
                    podeAbrirOs={podeAbrirOs}
                />
            ) : (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-700 p-10 text-center text-sm text-slate-500">
                    Selecione uma embarcação para ver o calendário anual de manutenção.
                </div>
            )}
        </div>
    );
}
