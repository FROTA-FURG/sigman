import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useForm, router, usePage } from '@inertiajs/react';
import DateInputWithCalendar from '@/Components/DateInputWithCalendar';
import { ehDevOuTI, ehEngenheiro, ehEstagiario, ehCoordenador } from '@/utils/roles';
import PriorityMatrix from './PriorityMatrix';
import OriginFlags from './OriginFlags';
import OsActivities from './OsActivities';
import OsHistorico from './OsHistorico';
import MotivoInativacao from './MotivoInativacao';
import OsImagens from './OsImagens';
import ImagensNoPdf, { useImagensNoPdf } from './ImagensNoPdf';
import { baixarOsPdf, rotuloEquipamento, ultimaAtualizacao } from '../lib/os';

/*
 * onAbrirOs(id): troca o modal para outra OS (a geradora, a gerada, uma citada
 * no histórico). Sem ele, abre a página da OS.
 * todasOs: lista das OS da tela, para achar a geradora/gerada pelo vínculo.
 * onVerHistorico(os): leva para a aba Histórico já nesta tarefa.
 */
export default function EditWorkOrderModal({ isOpen, onClose, osData, equipments = [], users: usersProp, currentUser, onAbrirOs, todasOs = [], onVerHistorico }) {
    const [mounted, setMounted] = useState(false);

    // Empresas terceirizadas disponíveis para vincular (vem das props da página)
    const thirdParties = usePage().props.thirdParties ?? [];
    // Responsáveis para lançar atividade: vêm por parâmetro ou das props da página.
    const users = usersProp ?? usePage().props.users ?? [];
    const [baixando, setBaixando] = useState(false);
    const [imagensNoPdf, setImagensNoPdf] = useImagensNoPdf();

    const { data, setData, put, processing, errors, reset, isDirty } = useForm({
        equipment_id: '',
        description: '',
        maintenance_type: '',
        priority: '',
        status: '',
        periodicity: '',
        in_52_week_plan: false,
        is_docking: false,
        is_extra_activity: false,
        engineer_comment: '',
        vendor_name: '',
        third_party_id: '',
        estimated_hours: '',
        created_at: '',
        started_at: '',
        completed_at: '',
    });

    useEffect(() => {
        setMounted(true);
    }, []);

    // created_at é uma DATA-ALVO (sempre meia-noite UTC, sem hora real) --
    // pega a data direto da string. started_at/completed_at são instantes
    // de verdade (vêm de now()), então precisam converter UTC -> fuso local
    // antes de extrair o dia, senão à noite no Brasil mostra o dia seguinte.
    const toLocalDateInputValue = (isoString) => {
        if (!isoString) return '';
        const d = new Date(isoString);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    /** yyyy-mm-dd (contrato do BrDateInput) -> dd/mm/aaaa, sem passar por Date. */
    const formatarDataBr = (valor) => {
        if (!valor) return '';
        const [ano, mes, dia] = valor.split('T')[0].split('-');
        return ano && mes && dia ? `${dia}/${mes}/${ano}` : '';
    };

    /**
     * Quando o agendamento foi confirmado. approved_at é o carimbo da
     * validação do engenheiro (é o que existe numa OS agendada; o
     * dispatched_at só é preenchido quando a data chega e a OS é disparada
     * de fato). Instante real -> converte pro fuso local.
     */
    const dataDoAgendamento = (() => {
        const carimbo = osData?.approved_at || osData?.dispatched_at;
        if (!carimbo) return null;
        return new Date(carimbo).toLocaleString('pt-BR', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
        });
    })();

    useEffect(() => {
        if (osData && isOpen) {
            const formattedDate = osData.created_at
                ? osData.created_at.substring(0, 10)
                : '';

            setData({
                equipment_id: osData.equipment_id || '',
                description: osData.description || '',
                maintenance_type: osData.maintenance_type || 'corrective',
                priority: osData.priority || 'medium',
                status: osData.status || 'open',
                periodicity: osData.periodicity || '',
                in_52_week_plan: Boolean(osData.in_52_week_plan),
                is_docking: Boolean(osData.is_docking),
                is_extra_activity: Boolean(osData.is_extra_activity),
                engineer_comment: osData.engineer_comment || '',
                vendor_name: osData.vendor_name || '',
                third_party_id: osData.third_party_id || '',
                estimated_hours: osData.estimated_hours || '',
                created_at: formattedDate,
                started_at: toLocalDateInputValue(osData.started_at),
                completed_at: toLocalDateInputValue(osData.completed_at),
            });
        }
    }, [osData?.id, isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    const submit = (e) => {
        e.preventDefault();
        put(route('work-orders.update', osData.id), {
            onSuccess: () => {
                reset();
                onClose();
            },
        });
    };

    const handleDelete = () => {
        if (confirm('Tem certeza que deseja excluir esta Ordem de Serviço? Esta ação não pode ser desfeita.')) {
            router.delete(route('work-orders.destroy', osData.id), {
                onSuccess: () => onClose(),
            });
        }
    };

    if (!isOpen || !mounted || !osData) return null;

    // Identificação do Equipamento Atual e sua Embarcação
    const currentEq = equipments.find(x => x.id === data.equipment_id);
    const vesselPrefix = currentEq?.vessel?.tag || currentEq?.vessel?.prefix || '-';
    const eqVesselId = currentEq?.vessel_id || currentEq?.vessel?.id;

    // Lógica de Permissão de Edição Global (ver utils/roles.js)
    const isTI = ehDevOuTI(currentUser);
    const isEngenheiro = ehEngenheiro(currentUser);
    const isEstagiario = ehEstagiario(currentUser);

    const userVesselId = currentUser?.vessel_id;
    const isLinkedToVessel = Boolean(currentUser?.has_fleet_access) || String(eqVesselId) === String(userVesselId);

    // Editável por TI, coordenador, engenheiro ou o estagiário daquela embarcação
    // (mesma regra de WorkOrderController::canEdit, que é a trava que vale).
    const isCoordenador = ehCoordenador(currentUser);
    const atualizacao = ultimaAtualizacao(osData);
    const canEdit = isTI || isEngenheiro || isCoordenador || (isEstagiario && isLinkedToVessel);

    // Status: TI/Engenheiro mudam em qualquer OS; estagiário também pode,
    // mas só na OS da própria embarcação -- fora dela, continua só
    // aprovando (intern_status, no seu Planejamento).
    const canChangeStatus = canEdit;

    // A observação do engenheiro é da gestão. O estagiário até abre este modal
    // (edita outros campos da OS da embarcação dele), mas o campo fica só de
    // leitura — a trava de verdade está no servidor, isto aqui é a interface.
    // O dev não escreve em nome da engenharia (mesma regra de WorkOrderController::canComment).
    const canComment = isEngenheiro || isCoordenador;

    // Fotos: quem edita a OS e o terceiro nas OS da empresa dele (o servidor confere).
    const ehTerceiro = String(currentUser?.role?.name || currentUser?.role || '').toLowerCase() === 'terceiro';
    const podeAnexar = canEdit || (ehTerceiro && osData?.third_party_id && osData.third_party_id === currentUser?.third_party_id);

    // Vínculos da reprogramação: de qual OS esta nasceu e qual nasceu dela.
    const origem = osData?.rescheduled_from || todasOs.find((o) => o.id === osData?.rescheduled_from_id) || null;
    const sucessora = osData?.rescheduled_to || todasOs.find((o) => o.rescheduled_from_id === osData?.id) || null;
    const dataCurta = (iso) => (iso ? iso.substring(0, 10).split('-').reverse().join('/') : '');
    const abrirOs = (id) => {
        if (!id || id === osData?.id) return;
        if (isDirty && !window.confirm('Há alterações não salvas nesta OS. Descartar e abrir a outra?')) return;
        if (onAbrirOs) onAbrirOs(id);
        else router.visit(route('work-orders.show', id));
    };

    // Estilo padrão para os inputs dependendo da permissão
    const inputClasses = `w-full rounded-md border border-slate-700 p-2 text-sm focus:border-blue-500 ${!canEdit ? 'bg-slate-800/50 text-slate-500 cursor-not-allowed' : 'bg-slate-950 text-slate-300'}`;
    const statusInputClasses = `w-full rounded-md border border-slate-700 p-2 text-sm focus:border-blue-500 ${!canChangeStatus ? 'bg-slate-800/50 text-slate-500 cursor-not-allowed' : 'bg-slate-950 text-slate-300'}`;

    return createPortal(
        <>
            <style>{`
                @keyframes overlayFade { from { opacity: 0; backdrop-filter: blur(0px); } to { opacity: 1; backdrop-filter: blur(12px); } }
                @keyframes modalSlide { from { opacity: 0; transform: translateY(30px) scale(0.95); } to { opacity: 1; transform: translateY(0) scale(1); } }
                .animate-overlay { animation: overlayFade 0.3s ease-out forwards; }
                .animate-modal { animation: modalSlide 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
            `}</style>

            <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-md animate-overlay p-4">
                <div className="relative flex w-full max-w-4xl max-h-[90vh] flex-col overflow-hidden rounded-xl bg-slate-900 shadow-2xl ring-1 ring-slate-700 animate-modal">

                    <div className="flex shrink-0 items-center justify-between border-b border-slate-700/50 bg-slate-900 px-6 py-4">
                        <div>
                            <h3 className="text-base font-bold text-white flex items-center gap-2">
                                {canEdit ? 'Edição de Ordem de Serviço' : 'Visualização de Ordem de Serviço'}
                                <span className="bg-slate-800 text-blue-400 px-2 py-0.5 rounded text-xs font-mono border border-slate-700">
                                    {osData.os_number}
                                </span>
                            </h3>
                            {atualizacao && (
                                <p className="mt-1 text-[11px] text-slate-500">Última atualização: <span className="text-slate-300">{atualizacao.quem}</span> em {atualizacao.quando}</p>
                            )}
                            {!canEdit && (
                                <p className="text-[10px] text-orange-400 mt-1">Você não tem permissão para editar os dados desta OS.</p>
                            )}
                        </div>

                        <div className="flex items-center gap-1">
                            {onVerHistorico && (
                                <button type="button" onClick={() => { if (!isDirty || window.confirm('Há alterações não salvas. Descartar e ir para o histórico?')) onVerHistorico(osData); }}
                                        className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-violet-300"
                                        title="Ver todas as OS desta tarefa no equipamento, em linha do tempo">
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                    Histórico da tarefa
                                </button>
                            )}
                            {osData.images?.length > 0 && <ImagensNoPdf valor={imagensNoPdf} onChange={setImagensNoPdf} quantidade={osData.images.length} />}
                            <button type="button" disabled={baixando}
                                    onClick={async () => { setBaixando(true); try { await baixarOsPdf(osData, { comImagens: imagensNoPdf }); } finally { setBaixando(false); } }}
                                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-emerald-400 disabled:opacity-50"
                                    title="Baixar o PDF desta OS para impressão">
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                                {baixando ? 'Gerando...' : 'Baixar PDF'}
                            </button>
                            <button onClick={onClose} type="button" className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                        </div>
                    </div>

                    <div className="custom-scrollbar flex-1 overflow-y-auto bg-slate-900 p-6">
                        {(origem || sucessora) && (
                            <div className="mb-6 flex flex-wrap items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/5 px-4 py-2.5 text-xs">
                                {origem && (
                                    <button type="button" onClick={() => abrirOs(origem.id)} className="group flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-slate-300 ring-1 ring-slate-600 hover:bg-violet-600 hover:text-white hover:ring-violet-400" title="Voltar para a OS que gerou esta">
                                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                                        Gerada a partir da <span className="font-mono font-bold">{origem.os_number}</span>
                                    </button>
                                )}
                                {sucessora && (
                                    <button type="button" onClick={() => abrirOs(sucessora.id)} className="group flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-slate-300 ring-1 ring-slate-600 hover:bg-violet-600 hover:text-white hover:ring-violet-400" title="Abrir a OS gerada a partir desta">
                                        {osData.is_inactive ? 'Reprogramada para' : 'Próxima ocorrência'} <span className="font-mono font-bold">{sucessora.os_number}</span>
                                        {sucessora.created_at && <span className="text-slate-500 group-hover:text-violet-100">· {dataCurta(sucessora.created_at)}</span>}
                                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                                    </button>
                                )}
                            </div>
                        )}

                        <form id="editOsForm" onSubmit={submit} className="space-y-6">

                            {/* IDENTIFICAÇÃO DO ATIVO */}
                            <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4 space-y-4">
                                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Identificação do Ativo</h4>

                                <div className="grid grid-cols-1">
                                    <label className="mb-1 block text-xs font-medium text-slate-400">Equipamento {canEdit && <span className="text-red-500">*</span>}</label>
                                    <select
                                        value={data.equipment_id}
                                        onChange={e => setData('equipment_id', e.target.value)}
                                        disabled={!canEdit}
                                        className={inputClasses}
                                    >
                                        <option value="">Selecione o Equipamento...</option>
                                        {equipments.map(eq => (
                                            <option key={eq.id} value={eq.id}>{rotuloEquipamento(eq)}</option>
                                        ))}
                                    </select>
                                    {errors.equipment_id && <span className="text-xs text-red-500">{errors.equipment_id}</span>}
                                </div>

                                {currentEq && (
                                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-5 pt-3 border-t border-slate-700/50 mt-3">
                                        <div>
                                            <label className="block text-[10px] font-medium text-slate-500 uppercase">Embarcação</label>
                                            <span className="text-sm font-bold text-white">{vesselPrefix}</span>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-medium text-slate-500 uppercase">TAG nova</label>
                                            <span className="text-sm font-mono text-blue-300">{currentEq.tag_number || '-'}</span>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-medium text-slate-500 uppercase">TAG antiga</label>
                                            <span className="text-sm font-mono text-slate-400">{currentEq.tag_antigo || '-'}</span>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-medium text-slate-500 uppercase">Marca</label>
                                            <span className="text-sm text-slate-300">{currentEq.manufacturer || currentEq.marca || '-'}</span>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-medium text-slate-500 uppercase">Modelo</label>
                                            <span className="text-sm text-slate-300">{currentEq.model || currentEq.modelo || '-'}</span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* DESCRIÇÃO: uma das primeiras coisas da OS */}
                            <div>
                                <label className="mb-1 block text-xs font-medium text-slate-400">Descrição do Problema / Serviço {canEdit && <span className="text-red-500">*</span>}</label>
                                <textarea
                                    rows="4"
                                    value={data.description}
                                    onChange={e => setData('description', e.target.value)}
                                    disabled={!canEdit}
                                    className={`${inputClasses} resize-none`}
                                />
                                {errors.description && <span className="text-xs text-red-500">{errors.description}</span>}
                            </div>

                            {/* RESTANTE DO FORMULÁRIO */}
                            <div>
                                <label className="mb-1 block text-xs font-medium text-slate-400">Prioridade e prazo para resolver {canEdit && <span className="text-red-500">*</span>}</label>
                                <PriorityMatrix value={data.priority} onChange={v => setData('priority', v)} disabled={!canEdit} />
                                {errors.priority && <span className="text-xs text-red-500">{errors.priority}</span>}
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-400">Tipo de Manut. {canEdit && <span className="text-red-500">*</span>}</label>
                                    <select value={data.maintenance_type} onChange={e => setData('maintenance_type', e.target.value)} disabled={!canEdit} className={inputClasses}>
                                        <option value="corrective">Corretiva</option>
                                        <option value="preventive">Preventiva</option>
                                        <option value="predictive">Preditiva</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-400">Status {canChangeStatus && <span className="text-red-500">*</span>}</label>
                                    <select
                                        value={data.status}
                                        onChange={e => setData('status', e.target.value)}
                                        disabled={!canChangeStatus}
                                        className={statusInputClasses}
                                        title={!canChangeStatus && canEdit ? 'Só engenheiro, TI ou estagiário da própria embarcação mudam o status -- fora dela, aprove pelo Planejamento.' : undefined}
                                    >
                                        <option value="open">Aberto (Não Iniciado)</option>
                                        <option value="in_progress">Em Andamento</option>
                                        <option value="scheduled">Agendada (Futuro)</option>
                                        <option value="completed">Concluída</option>
                                        <option value="cancelled">Cancelada</option>
                                    </select>
                                    {errors.status && <p className="mt-1 text-xs font-medium text-red-400">{errors.status}</p>}
                                    {!canChangeStatus && canEdit && (
                                        <p className="mt-1 text-[10px] text-slate-500">Só engenheiro, TI ou estagiário da própria embarcação mudam o status da OS. Aprove pelo Planejamento.</p>
                                    )}
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-400">Periodicidade</label>
                                    <select value={data.periodicity} onChange={e => setData('periodicity', e.target.value)} disabled={!canEdit} className={inputClasses}>
                                        <option value="">Nenhuma (Avulsa)</option>
                                        <option value="daily">Diário</option>
                                        <option value="weekly">Semanal</option>
                                        <option value="biweekly">Quinzenal</option>
                                        <option value="monthly">Mensal</option>
                                        <option value="bimonthly">Bimestral</option>
                                        <option value="quarterly">Trimestral</option>
                                        <option value="semiannual">Semestral</option>
                                        <option value="annual">Anual</option>
                                        <option value="biennial">Bianual</option>
                                        <option value="triennial">Trianual</option>
                                        <option value="quadrennial">Quadrienal</option>
                                        <option value="sexennial">Sexênio</option>
                                    </select>
                                    {errors.periodicity && <span className="text-xs text-red-500">{errors.periodicity}</span>}
                                </div>
                            </div>

                            <OriginFlags data={data} setData={setData} disabled={!canEdit} error={errors.is_extra_activity} />

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-400">
                                        SS Vinculada
                                    </label>
                                    <div className={`w-full rounded-md border p-2 text-sm ${osData.ss_number ? 'border-emerald-700 bg-emerald-950/30 text-emerald-400' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>
                                        {osData.ss_number || 'Nenhuma'}
                                    </div>
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-400">Horas Estimadas (Hh)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={data.estimated_hours}
                                        onChange={e => setData('estimated_hours', e.target.value)}
                                        disabled={!canEdit}
                                        placeholder="Ex: 2.5"
                                        className={inputClasses}
                                    />
                                    {errors.estimated_hours && <span className="text-xs text-red-500">{errors.estimated_hours}</span>}
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-400">Empresa Terceirizada (perfil)</label>
                                    <select
                                        value={data.third_party_id}
                                        onChange={e => setData('third_party_id', e.target.value)}
                                        disabled={!canEdit}
                                        className={inputClasses}
                                    >
                                        <option value="">Nenhuma (OS interna)</option>
                                        {thirdParties.map(tp => (
                                            <option key={tp.id} value={tp.id}>{tp.razao_social}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {/* AS 3 DATAS DA OS JUNTAS: prevista, início real, fim real */}
                            <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
                                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">Datas</h4>
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                    <div>
                                        <label className="mb-1 block text-xs font-medium text-slate-400">Data da OS {canEdit && <span className="text-red-500">*</span>}</label>
                                        <DateInputWithCalendar
                                            value={data.created_at}
                                            onChange={value => setData('created_at', value)}
                                            disabled={!canEdit}
                                            className={inputClasses}
                                        />
                                        <p className="mt-1 text-[10px] text-slate-500">Data prevista (planejada) da OS.</p>
                                        {errors.created_at && <span className="text-xs text-red-500">{errors.created_at}</span>}
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-medium text-slate-400">Data de Início Real</label>
                                        <DateInputWithCalendar
                                            value={data.started_at}
                                            onChange={value => setData('started_at', value)}
                                            disabled={!canEdit}
                                            className={inputClasses}
                                        />
                                        <p className="mt-1 text-[10px] text-slate-500">
                                            {data.started_at ? 'Preenchida automaticamente ao marcar "Em Andamento"; ajuste aqui se esqueceram de mudar o status na hora.' : 'Ainda não iniciada.'}
                                        </p>
                                        {errors.started_at && <span className="text-xs text-red-500">{errors.started_at}</span>}
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-medium text-slate-400">Data Fim da OS</label>
                                        <DateInputWithCalendar
                                            value={data.completed_at}
                                            onChange={value => setData('completed_at', value)}
                                            disabled={!canEdit}
                                            className={inputClasses}
                                        />
                                        <p className="mt-1 text-[10px] text-slate-500">
                                            {data.completed_at ? 'Preenchida automaticamente ao marcar "Concluída"; ajuste aqui se necessário.' : 'Ainda não concluída.'}
                                        </p>
                                        {errors.completed_at && <span className="text-xs text-red-500">{errors.completed_at}</span>}
                                    </div>
                                </div>
                                <p className="mt-3 text-[10px] text-slate-500">Pra lançar uma OS antiga no sistema, dá pra preencher início e fim direto aqui, sem depender da mudança de status.</p>

                                {/* OS agendada: a data em que ela entra em vigor é a própria Data da
                                    OS -- é ela que o app:check-scheduled-os compara com "hoje" pra
                                    liberar a OS e avisar os responsáveis. */}
                                {data.status === 'scheduled' && (
                                    <div className="mt-3 rounded-lg border border-purple-500/30 bg-purple-500/5 p-3">
                                        <div className="flex items-center gap-2">
                                            <svg className="h-4 w-4 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                                            <span className="text-xs font-semibold text-purple-300">Ordem de Serviço agendada</span>
                                        </div>

                                        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                            <div>
                                                <span className="block text-[10px] uppercase tracking-wider text-slate-500">Agendada para</span>
                                                <span className="text-sm font-semibold text-slate-200">{formatarDataBr(data.created_at) || '—'}</span>
                                                <p className="mt-0.5 text-[10px] text-slate-500">Data prevista da OS. É nela que o sistema libera a OS sozinho e avisa os responsáveis.</p>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] uppercase tracking-wider text-slate-500">Agendada em</span>
                                                <span className="text-sm font-semibold text-slate-200">{dataDoAgendamento || 'Não registrado'}</span>
                                                <p className="mt-0.5 text-[10px] text-slate-500">
                                                    {dataDoAgendamento
                                                        ? 'Quando o agendamento foi confirmado no sistema.'
                                                        : 'OS agendada antes deste registro existir (importação do plano), por isso sem data de confirmação.'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ATIVIDADES: lançar/editar direto aqui (salva na hora) */}
                            {osData?.is_inactive && (
                                <div className="rounded-lg border border-orange-500/30 bg-orange-500/5 p-4">
                                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-orange-300">OS inativada · motivo</h4>
                                    <MotivoInativacao os={osData} podeEditar={canEdit} />
                                </div>
                            )}

                            <OsImagens os={osData} podeAnexar={podeAnexar} />

                            <OsActivities os={osData} users={users} />

                            <OsHistorico eventos={osData?.events || []} onAbrirOs={abrirOs} />

                            {/* INFORMAÇÕES DE VALIDAÇÃO (SOMENTE LEITURA) */}
                            <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4 space-y-4">
                                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                                    <svg className="h-4 w-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                    Observação do Estagiário
                                </h4>
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                    <div>
                                        <label className="mb-1 block text-[10px] font-medium text-slate-500 uppercase tracking-wider">Status da Validação</label>
                                        <div className="text-sm font-bold text-white">
                                            {osData.intern_status === 'approved' ? (
                                                <span className="text-emerald-400 flex items-center gap-1.5"><svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>Aprovada</span>
                                            ) : osData.intern_status === 'waiting' ? (
                                                <span className="text-orange-400 flex items-center gap-1.5"><svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>Aguardando Insumo</span>
                                            ) : (
                                                <span className="text-slate-400">Pendente</span>
                                            )}
                                        </div>
                                    </div>
                                    <div>
                                        <label className="mb-1 block text-[10px] font-medium text-slate-500 uppercase tracking-wider">Validado Por</label>
                                        <div className="text-sm font-medium text-slate-300">{osData.intern_name || '-'}</div>
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="mb-1 block text-[10px] font-medium text-slate-500 uppercase tracking-wider">Motivo do Atraso / Falta de Material</label>
                                        <div className="text-sm text-slate-400 bg-slate-950/50 p-2.5 rounded-md border border-slate-700/50 min-h-[44px]">
                                            {osData.intern_reason || 'Nenhuma observação registrada.'}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* OBSERVAÇÃO DO ENGENHEIRO */}
                            <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                    <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                                        <svg className="h-4 w-4 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 4v-4z" /></svg>
                                        Observação do Engenheiro
                                    </h4>
                                    {osData.engineer_comment_by && (
                                        <span className="text-[10px] text-slate-500">
                                            Último registro: {osData.engineer_comment_by}
                                            {osData.engineer_comment_at ? ` em ${new Date(osData.engineer_comment_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                                        </span>
                                    )}
                                </div>

                                {canComment ? (
                                    <>
                                        <textarea
                                            rows="3"
                                            value={data.engineer_comment}
                                            onChange={e => setData('engineer_comment', e.target.value)}
                                            placeholder="Oriente a equipe, responda o que o estagiário apontou, registre uma decisão de planejamento..."
                                            className="w-full resize-none rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm text-slate-300 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                                        />
                                        <p className="mt-1 text-[10px] text-slate-500">Pode ser reescrito a qualquer momento; salvar com o campo vazio remove a observação.</p>
                                    </>
                                ) : (
                                    <div className="min-h-[44px] whitespace-pre-wrap rounded-md border border-slate-700/50 bg-slate-950/50 p-2.5 text-sm text-slate-400">
                                        {osData.engineer_comment || 'Nenhuma observação registrada pelo engenheiro.'}
                                    </div>
                                )}
                                {errors.engineer_comment && <span className="text-xs text-red-500">{errors.engineer_comment}</span>}
                            </div>

                        </form>
                    </div>

                    <div className="flex shrink-0 items-center justify-between border-t border-slate-700/50 bg-slate-900 px-6 py-4">
                        <button
                            type="button"
                            onClick={handleDelete}
                            disabled={processing || !canEdit}
                            className="text-sm font-medium text-red-500 hover:text-red-400 transition-colors disabled:opacity-30 disabled:cursor-not-allowed flex items-center"
                        >
                            <svg className="w-4 h-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                            Excluir OS
                        </button>

                        <div className="flex gap-3">
                            <button onClick={onClose} disabled={processing} type="button" className="rounded-lg px-4 py-2 text-sm font-medium text-slate-400 hover:bg-slate-800 disabled:opacity-50">
                                {canEdit ? 'Cancelar' : 'Fechar'}
                            </button>
                            <button
                                type="submit"
                                form="editOsForm"
                                disabled={processing || !canEdit}
                                className="flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-500 disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                                {processing ? 'Salvando...' : 'Salvar Alterações'}
                            </button>
                        </div>
                    </div>

                </div>
            </div>
        </>,
        document.body
    );
}
