const ROTULO = { open: 'Aberta', scheduled: 'Agendada' };

/*
 * Depois de inativar/reprogramar ou reagendar: mostra qual OS nasceu e
 * oferece abrir. `resultado` vem do servidor (flash "reprogramacao").
 */
export default function ResultadoReprogramacao({ resultado, onAbrirOs, onFechar }) {
    const { antiga, nova, reancoradas } = resultado;

    return (
        <div className="px-6 py-6 text-slate-300">
            <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                </span>
                <div>
                    <p className="font-semibold text-white">OS <span className="font-mono">{antiga.os_number}</span> inativada.</p>
                    {!nova && <p className="mt-0.5 text-sm text-slate-400">Sem reprogramação: nenhuma OS nova foi criada.</p>}
                </div>
            </div>

            {nova && (
                <div className="mt-4 rounded-lg border border-blue-500/30 bg-blue-500/10 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">OS gerada a partir dela</p>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-mono text-2xl font-bold text-white">{nova.os_number}</span>
                        <span className="text-sm text-slate-300">prevista para <strong>{nova.data}</strong></span>
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300 ring-1 ring-slate-600">{ROTULO[nova.status] || nova.status}</span>
                    </div>
                    {reancoradas > 0 && (
                        <p className="mt-2 text-xs text-slate-400">{reancoradas} ocorrência(s) futura(s) da mesma tarefa foram reancoradas a partir da nova data.</p>
                    )}
                </div>
            )}

            <div className="mt-6 flex justify-end gap-2">
                <button type="button" onClick={onFechar} className="rounded-lg px-4 py-2 text-sm font-bold text-slate-400 hover:bg-slate-800 hover:text-white">Fechar</button>
                {nova && onAbrirOs && (
                    <button type="button" onClick={() => onAbrirOs(nova.id)} className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500">
                        Abrir {nova.os_number}
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                    </button>
                )}
            </div>
        </div>
    );
}
