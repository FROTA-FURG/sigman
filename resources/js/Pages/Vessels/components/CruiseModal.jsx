import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import { autoria } from './autoriaEtapa';

/*
 * Criar/editar/excluir um cruzeiro (o agrupador das etapas). As datas dele
 * não se digitam: saem da primeira e da última etapa. Excluir leva as etapas
 * junto, então a confirmação diz quantas são.
 */
export default function CruiseModal({ aberto, onClose, vessel, cruzeiro = null, anoSugerido }) {
    const editando = Boolean(cruzeiro);
    const [form, setForm] = useState({ name: '', year: anoSugerido, notes: '' });
    const [erros, setErros] = useState({});
    const [salvando, setSalvando] = useState(false);
    const [confirmarExclusao, setConfirmarExclusao] = useState(false);

    useEffect(() => {
        if (!aberto) return;
        setErros({});
        setConfirmarExclusao(false);
        setForm(cruzeiro
            ? { name: cruzeiro.name, year: cruzeiro.year, notes: cruzeiro.notes || '' }
            : { name: `Cruzeiro ${anoSugerido}`, year: anoSugerido, notes: '' });
    }, [aberto, cruzeiro]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!aberto) return;
        const onKey = (e) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [aberto, onClose]);

    if (!aberto) return null;

    const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));
    const opcoes = {
        preserveScroll: true,
        preserveState: true,
        onSuccess: () => onClose(),
        onError: (e) => setErros(e),
        onFinish: () => setSalvando(false),
    };

    const salvar = (e) => {
        e.preventDefault();
        setSalvando(true);
        setErros({});
        if (editando) router.put(route('cruises.update', cruzeiro.id), form, opcoes);
        else router.post(route('cruises.store', vessel.id), form, opcoes);
    };

    const rotulo = 'mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400';
    const campo = 'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-600 focus:border-blue-500 focus:ring-blue-500';
    const Erro = ({ k }) => (erros[k] ? <p className="mt-1 text-xs text-red-400">{erros[k]}</p> : null);
    const qtdEtapas = cruzeiro?.legs?.length || 0;

    return createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={onClose}>
            <form onSubmit={salvar} onMouseDown={(e) => e.stopPropagation()} className="flex max-h-[calc(100vh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0b203c] shadow-2xl">
                <div className="flex shrink-0 items-start justify-between border-b border-slate-800 px-5 py-3">
                    <div>
                        <h3 className="text-base font-bold text-white">{editando ? 'Editar cruzeiro' : 'Novo cruzeiro'}</h3>
                        <p className="text-xs text-slate-400">{vessel.tag} — {vessel.name}</p>
                    </div>
                    <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Fechar">
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                    <div className="grid grid-cols-[1fr_100px] gap-3">
                        <div>
                            <label className={rotulo}>Nome</label>
                            <input required maxLength={120} value={form.name} onChange={set('name')} placeholder="Ex.: Cruzeiro 2027" className={campo} autoFocus />
                            <Erro k="name" />
                        </div>
                        <div>
                            <label className={rotulo}>Ano</label>
                            <input type="number" required min="2000" max="2100" value={form.year} onChange={set('year')} className={campo} />
                            <Erro k="year" />
                        </div>
                    </div>
                    <div>
                        <label className={rotulo}>Objetivo / observações <span className="font-normal normal-case tracking-normal text-slate-500">(opcional)</span></label>
                        <textarea rows={3} value={form.notes} onChange={set('notes')} className={campo} />
                        <Erro k="notes" />
                    </div>
                    <p className="text-[11px] text-slate-500">As datas do cruzeiro vêm da primeira e da última etapa. Depois de criar, adicione as etapas.</p>

                    {editando && (
                        <div className="space-y-0.5 rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-400">
                            {autoria(cruzeiro).map((linha) => <p key={linha}>{linha}</p>)}
                        </div>
                    )}

                    {editando && (
                        <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2.5">
                            {confirmarExclusao ? (
                                <div className="space-y-2 text-xs text-red-200">
                                    <p>
                                        Excluir <strong>{cruzeiro.name}</strong>
                                        {qtdEtapas > 0 ? <> e as suas <strong>{qtdEtapas} etapa{qtdEtapas > 1 ? 's' : ''}</strong>?</> : '?'} Não dá para desfazer.
                                    </p>
                                    <span className="flex gap-2">
                                        <button type="button" onClick={() => setConfirmarExclusao(false)} className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800">Não</button>
                                        <button type="button" disabled={salvando} onClick={() => { setSalvando(true); router.delete(route('cruises.destroy', cruzeiro.id), opcoes); }} className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-500 disabled:opacity-50">Sim, excluir</button>
                                    </span>
                                </div>
                            ) : (
                                <button type="button" onClick={() => setConfirmarExclusao(true)} className="text-xs font-semibold text-red-400 hover:text-red-300">
                                    Excluir cruzeiro{qtdEtapas > 0 ? ` (e ${qtdEtapas} etapa${qtdEtapas > 1 ? 's' : ''})` : ''}
                                </button>
                            )}
                        </div>
                    )}
                </div>

                <div className="flex shrink-0 justify-end gap-2 border-t border-slate-800 bg-slate-900/40 px-5 py-3">
                    <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800">Cancelar</button>
                    <button type="submit" disabled={salvando || !form.name.trim()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40">
                        {salvando ? 'Salvando...' : editando ? 'Salvar alterações' : 'Criar cruzeiro'}
                    </button>
                </div>
            </form>
        </div>,
        document.body,
    );
}
