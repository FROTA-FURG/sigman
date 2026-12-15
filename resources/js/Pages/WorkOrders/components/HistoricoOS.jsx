import { useEffect, useMemo, useState } from 'react';
import useEstadoSessao from '@/utils/useEstadoSessao';
import { getISOWeek } from '@/utils/weeks';
import EditWorkOrderModal from './EditWorkOrderModal';
import {
    OPCOES_STATUS, ROTULO_PERIODICIDADE, horasExecutadasOs, quemFez, selosDeOrigem, statusDaOs, ultimoEvento,
} from '../lib/os';

/*
 * Aba Histórico: a vida de cada tarefa de manutenção de um equipamento, em
 * linha do tempo. Tarefa = mesmo equipamento + mesma descrição (o mesmo
 * critério que o sistema usa para reancorar ocorrências futuras). Cada OS
 * mostra a situação (concluída no prazo ou não, inativada e por quê), as
 * horas executadas x estimadas e o vínculo com a próxima (reprogramada /
 * gerada ao concluir). Usa as OS que já vêm para a tela -- cada usuário vê
 * só as que pode ver.
 */

const ESTILO = {
    completed: { dot: 'bg-emerald-400 shadow-emerald-500/40', chip: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30' },
    inactive: { dot: 'bg-orange-400 shadow-orange-500/40', chip: 'bg-orange-500/15 text-orange-300 ring-orange-500/30' },
    cancelled: { dot: 'bg-slate-500 shadow-slate-500/30', chip: 'bg-slate-500/15 text-slate-300 ring-slate-500/30' },
    in_progress: { dot: 'bg-amber-400 shadow-amber-500/40', chip: 'bg-amber-500/15 text-amber-300 ring-amber-500/30' },
    scheduled: { dot: 'bg-violet-400 shadow-violet-500/40', chip: 'bg-violet-500/15 text-violet-300 ring-violet-500/30' },
    open: { dot: 'bg-sky-400 shadow-sky-500/40', chip: 'bg-sky-500/15 text-sky-300 ring-sky-500/30' },
};
const rotuloStatus = (st) => OPCOES_STATUS.find((o) => o.valor === st)?.rot || st;

const FILTROS = [
    { valor: 'todas', rot: 'Todas' },
    { valor: 'concluidas', rot: 'Concluídas', teste: (st) => st === 'completed' },
    { valor: 'inativadas', rot: 'Inativadas', teste: (st) => st === 'inactive' || st === 'cancelled' },
    { valor: 'abertas', rot: 'Em aberto', teste: (st) => ['open', 'scheduled', 'in_progress'].includes(st) },
];

const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').replace(/[.;:,\s]+$/, '').trim();
const chaveTarefa = (equipamentoId, descricao) => `${equipamentoId}|${normalizar(descricao)}`;
const diaDe = (iso) => { const [y, m, d] = iso.substring(0, 10).split('-'); return new Date(y, m - 1, d, 12); };
const br = (d) => d.toLocaleDateString('pt-BR');
const num = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** Dias entre a data prevista e a conclusão (negativo = antes). */
function diasDaConclusao(os) {
    if (!os.completed_at || !os.created_at) return null;
    const c = new Date(os.completed_at);
    const concl = new Date(c.getFullYear(), c.getMonth(), c.getDate(), 12);
    return Math.round((concl - diaDe(os.created_at)) / 86400000);
}

function tipoInativacao(os, temSucessora) {
    const ev = ultimoEvento(os, 'inativacao', 'reagendamento');
    if (ev?.action === 'reagendamento') return { rot: ev.from_value === 'periodicidade' ? 'Atrasada · reagendada para o próximo ciclo' : 'Atrasada · reagendada para nova data', ev };
    if (ev) return { rot: { periodicidade: 'Reprogramada pela periodicidade', nova_data: 'Reprogramada para nova data', sem_reagendamento: 'Inativada sem reagendar' }[ev.from_value] || 'Inativada', ev };
    return { rot: temSucessora ? 'Reprogramada' : 'Inativada', ev: null };
}

function Kpi({ rot, valor, detalhe, cor = 'text-white' }) {
    return (
        <div className="rounded-xl border border-slate-700/60 bg-slate-900/60 px-3 py-2.5">
            <p className={`text-lg font-bold leading-tight tabular-nums ${cor}`}>{valor}</p>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{rot}</p>
            {detalhe && <p className="mt-0.5 text-[10px] text-slate-400">{detalhe}</p>}
        </div>
    );
}

function BarraHh({ exec, est }) {
    if (!est) return <span className="text-slate-300">Executado <b>{num(exec)} Hh</b> <span className="text-slate-500">· sem estimativa</span></span>;
    const acima = exec - est > 0.05;
    return (
        <div>
            <div className="flex justify-between gap-2 text-slate-300">
                <span>Executado <b className={acima ? 'text-red-300' : ''}>{num(exec)} Hh</b></span>
                <span className="text-slate-400">Estimado <b>{num(est)} Hh</b></span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-700">
                <div className={`h-full rounded-full transition-all duration-500 ${acima ? 'bg-red-400' : 'bg-emerald-400'}`} style={{ width: `${Math.min(100, (exec / est) * 100)}%` }} />
            </div>
            {acima && <p className="mt-0.5 text-[10px] font-semibold text-red-300">+{num(exec - est)} Hh acima do estimado</p>}
        </div>
    );
}

function CartaoOs({ os, sucessora, aberto, onAlternar, onAbrir }) {
    const st = statusDaOs(os);
    const estilo = ESTILO[st] || ESTILO.open;
    const prevista = diaDe(os.created_at);
    const dias = diasDaConclusao(os);
    const exec = horasExecutadasOs(os);
    const est = Number(os.estimated_hours) || 0;
    const inativa = os.is_inactive ? tipoInativacao(os, Boolean(sucessora)) : null;
    const atividades = [...(os.activities || [])].sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
    const imagens = os.images || [];

    return (
        <div className="group rounded-xl border border-slate-700/70 bg-slate-800/40 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-500/50 hover:bg-slate-800/70 hover:shadow-lg hover:shadow-violet-950/40">
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => onAbrir(os)} className="font-mono text-sm font-bold text-blue-300 hover:text-blue-200 hover:underline" title="Abrir a OS">
                    {os.os_number}
                </button>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset ${estilo.chip}`}>{rotuloStatus(st)}</span>
                {selosDeOrigem(os).map((s) => (
                    <span key={s.rot} title={s.titulo} className={`rounded px-1 py-px text-[8px] font-bold ring-1 ring-inset ${s.cls}`}>{s.rot}</span>
                ))}
                <span className="ml-auto text-[11px] text-slate-400">Prevista <b className="text-slate-200">{br(prevista)}</b> · Sem {getISOWeek(prevista)}</span>
            </div>

            <div className="mt-2.5 grid gap-3 text-[11px] sm:grid-cols-3">
                <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Conclusão</p>
                    {os.completed_at ? (
                        <p className="text-slate-200">
                            {br(new Date(os.completed_at))}
                            <span className={`ml-1 font-semibold ${dias <= 0 ? 'text-emerald-300' : dias <= 7 ? 'text-amber-300' : 'text-red-300'}`}>
                                · {dias === 0 ? 'no dia previsto' : dias < 0 ? `${-dias} dia(s) antes` : `${dias} dia(s) depois`}
                            </span>
                        </p>
                    ) : <p className="text-slate-500">—</p>}
                </div>
                <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Hora-homem</p>
                    <BarraHh exec={exec} est={est} />
                </div>
                <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Registro</p>
                    <p className="text-slate-300">
                        {atividades.length} {atividades.length === 1 ? 'atividade' : 'atividades'}
                        {imagens.length > 0 && <span className="text-sky-300"> · {imagens.length} foto{imagens.length > 1 ? 's' : ''}</span>}
                    </p>
                </div>
            </div>

            {inativa && (
                <div className="mt-2.5 rounded-lg border border-orange-500/25 bg-orange-500/5 px-3 py-2 text-[11px]">
                    <p className="font-semibold text-orange-300">
                        {inativa.rot}
                        {inativa.ev && <span className="font-normal text-slate-400"> · por {quemFez(inativa.ev)} em {br(new Date(inativa.ev.created_at))}</span>}
                    </p>
                    <p className={`mt-0.5 ${os.inactivation_reason ? 'text-slate-200' : 'italic text-slate-500'}`}>
                        Motivo: {os.inactivation_reason || 'não informado'}
                    </p>
                </div>
            )}

            {(atividades.length > 0 || imagens.length > 0) && (
                <button type="button" onClick={onAlternar} className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-violet-300">
                    <svg className={`h-3.5 w-3.5 transition-transform ${aberto ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                    {aberto ? 'Esconder detalhes' : 'Ver atividades e fotos'}
                </button>
            )}

            {aberto && (
                <div className="mt-2 space-y-2 border-t border-slate-700/50 pt-2">
                    {atividades.map((a) => {
                        const h = a.completed_at ? (new Date(a.completed_at) - new Date(a.started_at)) / 3600000 : null;
                        const quem = a.responsible_user?.nickname || a.responsible_user?.username || a.responsible_name;
                        return (
                            <div key={a.id} className="flex gap-2 text-[11px]">
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                                <div className="flex-1">
                                    <p className="text-slate-200">{a.description}</p>
                                    <p className="text-slate-500">
                                        {new Date(a.started_at).toLocaleDateString('pt-BR')}
                                        {quem && ` · ${quem}`}
                                        {h !== null ? ` · ${num(Math.max(h, 0))} Hh` : ' · em andamento'}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                    {imagens.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {imagens.map((img) => (
                                <button key={img.id} type="button" onClick={() => onAbrir(os)} title={img.caption || img.original_name} className="h-14 w-14 overflow-hidden rounded-md border border-slate-700 hover:border-violet-400">
                                    <img src={route('work-orders.images.file', { image: img.id, miniatura: 1 })} alt={img.caption || img.original_name} loading="lazy" className="h-full w-full object-cover" />
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function LinhaDoTempo({ lista, todasDaTarefa, expandidos, alternar, onAbrir }) {
    if (lista.length === 0) return <p className="py-6 text-center text-xs text-slate-500">Nenhuma OS com esse filtro.</p>;
    return (
        <ol className="relative">
            {lista.map((os, i) => {
                const proxima = lista[i + 1];
                const sucessora = todasDaTarefa.find((o) => o.rescheduled_from_id === os.id);
                const ligada = proxima && proxima.rescheduled_from_id === os.id;
                const estilo = ESTILO[statusDaOs(os)] || ESTILO.open;
                return (
                    <li key={os.id} className="relative pl-8" style={{ animation: `histEntra .35s ease-out ${Math.min(i, 8) * 40}ms both` }}>
                        {proxima && <span className={`absolute left-[9px] top-5 bottom-0 w-0.5 ${ligada ? 'bg-gradient-to-b from-violet-500/80 to-violet-500/30' : 'border-l-2 border-dashed border-slate-700'}`} />}
                        <span className={`absolute left-[3px] top-3.5 h-3.5 w-3.5 rounded-full shadow-lg ring-4 ring-slate-900 ${estilo.dot}`} />
                        <CartaoOs os={os} sucessora={sucessora} aberto={expandidos.has(os.id)} onAlternar={() => alternar(os.id)} onAbrir={onAbrir} />
                        {proxima && (
                            <div className="flex items-center gap-2 py-2 pl-1 text-[10px] font-semibold uppercase tracking-wider">
                                <svg className={`h-3.5 w-3.5 ${ligada ? 'text-violet-400' : 'text-slate-600'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" /></svg>
                                {ligada
                                    ? <span className="text-violet-300">{os.is_inactive ? 'Reprogramada' : 'Próxima gerada ao concluir'} → {proxima.os_number}</span>
                                    : <span className="text-slate-600">mesma tarefa, sem vínculo direto</span>}
                            </div>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

export default function HistoricoOS({ workOrders = [], equipments = [], users = [], currentUser, foco }) {
    const [busca, setBusca] = useEstadoSessao('sigman.os.historico.busca', '');
    const [modo, setModo] = useEstadoSessao('sigman.os.historico.modo', 'tarefa'); // 'tarefa' | 'equipamento'
    const [equipSel, setEquipSel] = useEstadoSessao('sigman.os.historico.equipamento', null);
    const [tarefaSel, setTarefaSel] = useEstadoSessao('sigman.os.historico.tarefa', null);
    const [filtro, setFiltro] = useState('todas');
    const [expandidos, setExpandidos] = useState(() => new Set());
    const [recolhidas, setRecolhidas] = useState(() => new Set()); // tarefas fechadas no modo "equipamento"
    const [osToEdit, setOsToEdit] = useState(null);

    const alternar = (id) => setExpandidos((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

    // OS por equipamento (só os equipamentos que têm OS visíveis para o usuário).
    const { porEquipamento, equipamentoDe } = useMemo(() => {
        const mapaEq = new Map(equipments.map((e) => [e.id, e]));
        const por = new Map();
        for (const os of workOrders) {
            const eq = mapaEq.get(os.equipment_id) || os.equipment;
            if (!eq) continue;
            if (!por.has(eq.id)) por.set(eq.id, { eq, lista: [] });
            por.get(eq.id).lista.push(os);
        }
        for (const v of por.values()) v.lista.sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
        return { porEquipamento: por, equipamentoDe: (id) => por.get(id)?.eq };
    }, [workOrders, equipments]);

    // Leva para cá vindo do modal / da página da OS ("Histórico da tarefa").
    useEffect(() => {
        if (!foco?.equipamento) return;
        const eq = equipamentoDe(foco.equipamento);
        if (eq) setBusca(eq.tag_number || eq.name || '');
        setEquipSel(foco.equipamento);
        setModo('tarefa');
        setTarefaSel(foco.tarefa ? chaveTarefa(foco.equipamento, foco.tarefa) : null);
        setFiltro('todas');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [foco?.chave]);

    // Resultados da busca: equipamentos que casam pela TAG/nome, ou que têm OS que casam pelo número/descrição.
    const termo = normalizar(busca);
    const resultados = useMemo(() => {
        const todos = [...porEquipamento.values()];
        const resumo = ({ eq, lista }, tarefaCasada = null) => ({
            eq,
            total: lista.length,
            inativas: lista.filter((o) => o.is_inactive).length,
            concluidas: lista.filter((o) => o.status === 'completed').length,
            tarefaCasada,
        });
        if (!termo) {
            // Sem busca: os equipamentos com mais história (concluídas + inativadas).
            return todos.map((g) => resumo(g))
                .sort((a, b) => (b.concluidas + b.inativas) - (a.concluidas + a.inativas) || b.total - a.total)
                .slice(0, 12);
        }
        const achados = [];
        for (const g of todos) {
            const eqCasa = [g.eq.tag_number, g.eq.tag_antigo, g.eq.name].some((v) => normalizar(v).includes(termo));
            const osCasada = eqCasa ? null : g.lista.find((o) => normalizar(o.os_number).includes(termo) || normalizar(o.description).includes(termo));
            if (eqCasa || osCasada) achados.push(resumo(g, osCasada ? chaveTarefa(g.eq.id, osCasada.description) : null));
        }
        return achados.sort((a, b) => b.total - a.total).slice(0, 60);
    }, [porEquipamento, termo]);

    const equipAtual = resultados.find((r) => r.eq.id === equipSel) ? equipSel : resultados[0]?.eq.id ?? null;
    const grupo = equipAtual ? porEquipamento.get(equipAtual) : null;

    // Tarefas do equipamento (mesma descrição), mais recentes primeiro.
    const tarefas = useMemo(() => {
        if (!grupo) return [];
        const mapa = new Map();
        for (const os of grupo.lista) {
            const k = chaveTarefa(grupo.eq.id, os.description);
            if (!mapa.has(k)) mapa.set(k, { chave: k, lista: [] });
            mapa.get(k).lista.push(os);
        }
        return [...mapa.values()].map((t) => {
            const ultima = t.lista[t.lista.length - 1];
            return { ...t, descricao: ultima.description, periodicidade: ultima.periodicity, ultima };
        }).sort((a, b) => (b.ultima.created_at || '').localeCompare(a.ultima.created_at || ''));
    }, [grupo]);

    const tarefaCasadaBusca = resultados.find((r) => r.eq.id === equipAtual)?.tarefaCasada;
    const tarefaAtual = tarefas.find((t) => t.chave === tarefaSel) || tarefas.find((t) => t.chave === tarefaCasadaBusca) || tarefas[0] || null;

    const testeFiltro = FILTROS.find((f) => f.valor === filtro)?.teste;
    const filtrar = (lista) => (testeFiltro ? lista.filter((o) => testeFiltro(statusDaOs(o))) : lista);

    // Números do que está na tela (a tarefa, ou o equipamento inteiro).
    const base = modo === 'tarefa' ? (tarefaAtual?.lista || []) : (grupo?.lista || []);
    const concluidas = base.filter((o) => o.status === 'completed');
    const atrasos = concluidas.map(diasDaConclusao).filter((d) => d !== null);
    const noPrazo = atrasos.filter((d) => d <= 0).length;
    const execConcl = concluidas.reduce((s, o) => s + horasExecutadasOs(o), 0);
    const estConcl = concluidas.reduce((s, o) => s + (Number(o.estimated_hours) || 0), 0);

    const osEmEdicao = osToEdit ? (workOrders.find((o) => o.id === osToEdit.id) ?? osToEdit) : null;
    const abrirOsPorId = (id) => { const alvo = workOrders.find((o) => o.id === id); if (alvo) setOsToEdit(alvo); };
    const focarTarefa = (os) => {
        setOsToEdit(null);
        setEquipSel(os.equipment_id);
        setModo('tarefa');
        setTarefaSel(chaveTarefa(os.equipment_id, os.description));
        setFiltro('todas');
    };

    const eq = grupo?.eq;
    const segmento = (valor, rot) => (
        <button type="button" onClick={() => setModo(valor)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${modo === valor ? 'bg-violet-600 text-white shadow-lg shadow-violet-900/50' : 'text-slate-400 hover:text-white'}`}>
            {rot}
        </button>
    );

    return (
        <div className="flex h-full flex-col gap-4">
            <style>{'@keyframes histEntra { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }'}</style>

            {/* Busca */}
            <div className="relative shrink-0 overflow-hidden rounded-2xl border border-slate-700/70 bg-gradient-to-br from-slate-900 via-slate-900 to-violet-950/50 p-4">
                <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-violet-600/10 blur-3xl" />
                <div className="relative flex flex-wrap items-center gap-3">
                    <div className="mr-2">
                        <h3 className="text-sm font-bold text-white">Histórico de manutenção</h3>
                        <p className="text-[11px] text-slate-400">Cada tarefa do equipamento em linha do tempo: concluídas, inativadas e por quê.</p>
                    </div>
                    <div className="relative min-w-[260px] flex-1">
                        <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                        <input
                            type="text"
                            value={busca}
                            onChange={(e) => { setBusca(e.target.value); setTarefaSel(null); }}
                            placeholder="Buscar por OS, TAG, equipamento ou descrição..."
                            className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-9 pr-9 text-sm text-slate-200 placeholder:text-slate-600 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                        />
                        {busca && (
                            <button type="button" onClick={() => { setBusca(''); setTarefaSel(null); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-white" aria-label="Limpar busca">
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                        )}
                    </div>
                    <div className="flex rounded-xl bg-slate-950/70 p-1 ring-1 ring-slate-700">
                        {segmento('tarefa', 'Só esta tarefa')}
                        {segmento('equipamento', 'Todas do equipamento')}
                    </div>
                </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
                {/* Equipamentos */}
                <aside className="custom-scrollbar min-h-0 space-y-1.5 overflow-y-auto pr-1">
                    <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        {termo ? `${resultados.length} equipamento(s) encontrados` : 'Equipamentos com mais histórico'}
                    </p>
                    {resultados.length === 0 && <p className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-500">Nada encontrado para "{busca}".</p>}
                    {resultados.map((r) => {
                        const ativo = r.eq.id === equipAtual;
                        return (
                            <button
                                key={r.eq.id}
                                type="button"
                                onClick={() => { setEquipSel(r.eq.id); setTarefaSel(r.tarefaCasada); }}
                                className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-all ${ativo ? 'border-violet-500/60 bg-violet-500/10 shadow-lg shadow-violet-950/40' : 'border-slate-800 bg-slate-900/50 hover:border-slate-600 hover:bg-slate-800/60'}`}
                            >
                                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-800 ring-1 ring-slate-700">
                                    {r.eq.image_url
                                        ? <img src={`/storage/${r.eq.image_url}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                                        : <svg className="h-5 w-5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-xs font-semibold text-slate-100">{r.eq.name || r.eq.tag_number}</span>
                                    <span className="block truncate font-mono text-[10px] text-slate-400">{r.eq.tag_number}{r.eq.vessel?.tag ? ` · ${r.eq.vessel.tag}` : ''}</span>
                                    <span className="mt-0.5 flex gap-2 text-[10px] text-slate-500">
                                        <span>{r.total} OS</span>
                                        {r.concluidas > 0 && <span className="text-emerald-400/80">{r.concluidas} concl.</span>}
                                        {r.inativas > 0 && <span className="text-orange-400/80">{r.inativas} inativ.</span>}
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </aside>

                {/* Detalhe */}
                <section className="custom-scrollbar min-h-0 overflow-y-auto pr-1">
                    {!eq ? (
                        <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700 p-10 text-center">
                            <p className="text-sm font-semibold text-slate-300">Busque um equipamento</p>
                            <p className="mt-1 text-xs text-slate-500">Pela TAG, pelo nome, pelo número de uma OS ou por um trecho da descrição.</p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {/* Equipamento */}
                            <div className="flex flex-wrap gap-4 rounded-2xl border border-slate-700/70 bg-slate-900/60 p-4">
                                {eq.image_url && (
                                    <a href={`/storage/${eq.image_url}`} target="_blank" rel="noreferrer" className="group relative h-28 w-40 shrink-0 overflow-hidden rounded-xl ring-1 ring-slate-700" title="Abrir a imagem do equipamento">
                                        <img src={`/storage/${eq.image_url}`} alt={eq.name} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110" />
                                        <span className="absolute inset-0 bg-gradient-to-t from-slate-950/70 to-transparent" />
                                    </a>
                                )}
                                <div className="min-w-0 flex-1">
                                    <p className="text-[10px] font-semibold uppercase tracking-wider text-violet-300">{eq.vessel?.name || eq.vessel?.tag || 'Equipamento'}</p>
                                    <h4 className="truncate text-lg font-bold text-white">{eq.name || eq.tag_number}</h4>
                                    <p className="font-mono text-xs text-slate-300">
                                        {eq.tag_number}
                                        {eq.tag_antigo && <span className="text-slate-500"> · antiga {eq.tag_antigo}</span>}
                                    </p>
                                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
                                        <Kpi rot={modo === 'tarefa' ? 'OS da tarefa' : 'OS do equipamento'} valor={base.length} />
                                        <Kpi rot="Concluídas" valor={concluidas.length} cor="text-emerald-300" />
                                        <Kpi rot="No prazo" valor={atrasos.length ? `${noPrazo} de ${atrasos.length}` : '—'} detalhe="concluídas até a data prevista" />
                                        <Kpi rot="Inativadas" valor={base.filter((o) => o.is_inactive).length} cor="text-orange-300" />
                                        <Kpi rot="Hh executadas" valor={num(execConcl)} detalhe="nas concluídas" />
                                        <Kpi rot="Hh estimadas" valor={num(estConcl)} detalhe="nas concluídas" cor={execConcl - estConcl > 0.05 ? 'text-red-300' : 'text-white'} />
                                    </div>
                                </div>
                            </div>

                            {/* Filtro por situação */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                {FILTROS.map((f) => (
                                    <button key={f.valor} type="button" onClick={() => setFiltro(f.valor)}
                                            className={`rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ring-inset transition-colors ${filtro === f.valor ? 'bg-violet-600 text-white ring-violet-400' : 'bg-slate-800/70 text-slate-400 ring-slate-700 hover:text-white'}`}>
                                        {f.rot}
                                    </button>
                                ))}
                            </div>

                            {modo === 'tarefa' ? (
                                <>
                                    {/* Escolha da tarefa */}
                                    <div className="custom-scrollbar flex gap-2 overflow-x-auto pb-1">
                                        {tarefas.map((t) => {
                                            const ativa = t.chave === tarefaAtual?.chave;
                                            const st = statusDaOs(t.ultima);
                                            return (
                                                <button key={t.chave} type="button" onClick={() => setTarefaSel(t.chave)} title={t.descricao}
                                                        className={`flex max-w-[260px] shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-all ${ativa ? 'border-violet-500/60 bg-violet-500/10 text-white' : 'border-slate-700 bg-slate-900/50 text-slate-400 hover:border-slate-500 hover:text-slate-200'}`}>
                                                    <span className={`h-2 w-2 shrink-0 rounded-full ${(ESTILO[st] || ESTILO.open).dot}`} />
                                                    <span className="truncate">{t.descricao}</span>
                                                    <span className="shrink-0 rounded-full bg-slate-800 px-1.5 text-[10px] font-bold text-slate-300">{t.lista.length}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {tarefaAtual && (
                                        <div className="rounded-2xl border border-slate-700/70 bg-slate-900/40 p-4">
                                            <p className="mb-3 text-sm font-semibold text-slate-100">
                                                {tarefaAtual.descricao}
                                                <span className="ml-2 text-[11px] font-normal text-slate-500">{ROTULO_PERIODICIDADE[tarefaAtual.periodicidade] || 'Avulsa'}</span>
                                            </p>
                                            <LinhaDoTempo lista={filtrar(tarefaAtual.lista)} todasDaTarefa={tarefaAtual.lista} expandidos={expandidos} alternar={alternar} onAbrir={setOsToEdit} />
                                        </div>
                                    )}
                                </>
                            ) : (
                                tarefas.map((t) => {
                                    const fechada = recolhidas.has(t.chave);
                                    const lista = filtrar(t.lista);
                                    if (lista.length === 0 && filtro !== 'todas') return null;
                                    return (
                                        <div key={t.chave} className="rounded-2xl border border-slate-700/70 bg-slate-900/40">
                                            <button type="button" onClick={() => setRecolhidas((s) => { const n = new Set(s); n.has(t.chave) ? n.delete(t.chave) : n.add(t.chave); return n; })}
                                                    className="flex w-full items-center gap-2 px-4 py-3 text-left">
                                                <svg className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${fechada ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                                <span className="flex-1 truncate text-sm font-semibold text-slate-100">{t.descricao}</span>
                                                <span className="text-[11px] text-slate-500">{ROTULO_PERIODICIDADE[t.periodicidade] || 'Avulsa'}</span>
                                                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">{lista.length} OS</span>
                                            </button>
                                            {!fechada && (
                                                <div className="px-4 pb-4">
                                                    <LinhaDoTempo lista={lista} todasDaTarefa={t.lista} expandidos={expandidos} alternar={alternar} onAbrir={setOsToEdit} />
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}
                </section>
            </div>

            <EditWorkOrderModal
                isOpen={!!osToEdit}
                onClose={() => setOsToEdit(null)}
                osData={osEmEdicao}
                equipments={equipments}
                users={users}
                currentUser={currentUser}
                todasOs={workOrders}
                onAbrirOs={abrirOsPorId}
                onVerHistorico={focarTarefa}
            />
        </div>
    );
}
