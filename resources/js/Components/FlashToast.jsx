import { useEffect, useState } from 'react';
import { usePage } from '@inertiajs/react';

/*
 * Aviso de uma vez (o "->with('success', ...)" dos controllers). Aparece no
 * canto, some sozinho em 6 s e fecha no X. Antes, essas mensagens eram
 * geradas pelo servidor mas nenhuma tela mostrava.
 */
export default function FlashToast() {
    const { flash } = usePage().props;
    const [aviso, setAviso] = useState(null); // { tipo, texto, chave }

    useEffect(() => {
        const texto = flash?.error || flash?.success;
        if (!texto) return undefined;
        setAviso({ tipo: flash?.error ? 'erro' : 'ok', texto, chave: Date.now() });
        const t = setTimeout(() => setAviso(null), 6000);
        return () => clearTimeout(t);
    }, [flash]);

    if (!aviso) return null;
    const ok = aviso.tipo === 'ok';

    return (
        <div key={aviso.chave} role="status" className="pointer-events-none fixed bottom-5 right-5 z-[10050] flex max-w-sm">
            <style>{`@keyframes toastIn { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }`}</style>
            <div
                className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur ${ok ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100' : 'border-red-500/40 bg-red-950/90 text-red-100'}`}
                style={{ animation: 'toastIn .25s ease-out' }}
            >
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'}`}>
                    {ok ? (
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                    ) : (
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01" /></svg>
                    )}
                </span>
                <p className="flex-1 leading-snug">{aviso.texto}</p>
                <button type="button" onClick={() => setAviso(null)} className="text-current opacity-60 hover:opacity-100" aria-label="Fechar aviso">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
            </div>
        </div>
    );
}
