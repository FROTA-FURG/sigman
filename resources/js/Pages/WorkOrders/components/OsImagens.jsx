import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';

/*
 * Imagens da OS (até 5). A foto é reduzida no navegador antes de subir
 * (máx. 1600 px, JPEG) -- foto de celular passa de 8 MB e o servidor aceita
 * pouco por arquivo; lá ela é reduzida de novo e ganha miniatura.
 * Quem vê a OS vê as imagens; quem pode anexar (podeAnexar) adiciona,
 * legenda e remove. Tudo fica no histórico da OS.
 */

export const MAXIMO_IMAGENS = 5;
const LADO_MAXIMO = 1600;

const urlImagem = (id, miniatura = false) => route('work-orders.images.file', miniatura ? { image: id, miniatura: 1 } : { image: id });

/** Reduz no navegador: devolve um File JPEG com no máximo 1600 px no lado maior. */
async function reduzir(arquivo) {
    let fonte;
    try {
        fonte = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
    } catch {
        fonte = await new Promise((ok, erro) => {
            const img = new Image();
            img.onload = () => ok(img);
            img.onerror = () => erro(new Error('ilegível'));
            img.src = URL.createObjectURL(arquivo);
        });
    }
    const largura = fonte.width;
    const altura = fonte.height;
    const escala = Math.min(1, LADO_MAXIMO / Math.max(largura, altura));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(largura * escala));
    canvas.height = Math.max(1, Math.round(altura * escala));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // PNG transparente vira fundo branco
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    const nome = arquivo.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nome, { type: 'image/jpeg' });
}

function Ampliada({ imagens, indice, setIndice, onFechar }) {
    const img = imagens[indice];
    const total = imagens.length;
    const anterior = useCallback(() => setIndice((i) => (i - 1 + total) % total), [setIndice, total]);
    const proxima = useCallback(() => setIndice((i) => (i + 1) % total), [setIndice, total]);

    useEffect(() => {
        const tecla = (e) => {
            if (e.key === 'Escape') { e.stopPropagation(); onFechar(); }
            if (e.key === 'ArrowLeft') anterior();
            if (e.key === 'ArrowRight') proxima();
        };
        window.addEventListener('keydown', tecla, true);
        return () => window.removeEventListener('keydown', tecla, true);
    }, [anterior, proxima, onFechar]);

    if (!img) return null;
    return (
        <div className="fixed inset-0 z-[10040] flex flex-col items-center justify-center bg-black/90 p-4" onClick={onFechar}>
            <div className="relative flex max-h-full max-w-5xl flex-col items-center" onClick={(e) => e.stopPropagation()}>
                <img src={urlImagem(img.id)} alt={img.caption || img.original_name} className="max-h-[80vh] max-w-full rounded-lg object-contain shadow-2xl" />
                <div className="mt-3 text-center text-sm text-slate-200">
                    <p className="font-semibold">{img.caption || img.original_name}</p>
                    <p className="text-xs text-slate-400">
                        Foto {indice + 1} de {total}
                        {img.uploader && ` · anexada por ${img.uploader.nickname || img.uploader.username}`}
                        {` em ${new Date(img.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                    </p>
                </div>
            </div>
            {total > 1 && (
                <>
                    <button type="button" onClick={(e) => { e.stopPropagation(); anterior(); }} className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Foto anterior">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                    </button>
                    <button type="button" onClick={(e) => { e.stopPropagation(); proxima(); }} className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Próxima foto">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                    </button>
                </>
            )}
            <button type="button" onClick={onFechar} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Fechar (Esc)">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
        </div>
    );
}

export default function OsImagens({ os, podeAnexar = false }) {
    const imagens = os?.images || [];
    const restam = MAXIMO_IMAGENS - imagens.length;
    const entrada = useRef(null);
    const [enviando, setEnviando] = useState(false);
    const [erro, setErro] = useState(null);
    const [arrastando, setArrastando] = useState(false);
    const [ampliada, setAmpliada] = useState(null); // índice
    const [editandoLegenda, setEditandoLegenda] = useState(null); // id
    const [legenda, setLegenda] = useState('');

    const enviar = async (lista) => {
        setErro(null);
        const arquivos = [...lista].filter((f) => f.type.startsWith('image/'));
        if (arquivos.length === 0) { setErro('Escolha arquivos de imagem (JPG, PNG ou WebP).'); return; }
        if (arquivos.length > restam) {
            setErro(restam > 0 ? `Esta OS aceita mais ${restam} imagem(ns) (limite de ${MAXIMO_IMAGENS}).` : `Esta OS já tem ${MAXIMO_IMAGENS} imagens. Remova uma para enviar outra.`);
            return;
        }
        setEnviando(true);
        try {
            const reduzidas = await Promise.all(arquivos.map(reduzir));
            router.post(route('work-orders.images.store', os.id), { imagens: reduzidas }, {
                forceFormData: true,
                preserveScroll: true,
                preserveState: true,
                onError: (e) => setErro(Object.values(e)[0] || 'Não foi possível enviar.'),
                onFinish: () => setEnviando(false),
            });
        } catch {
            setErro('Não foi possível ler uma das imagens.');
            setEnviando(false);
        }
    };

    const salvarLegenda = (id) => {
        router.patch(route('work-orders.images.update', { image: id }), { legenda }, {
            preserveScroll: true,
            preserveState: true,
            onSuccess: () => setEditandoLegenda(null),
        });
    };

    const remover = (img) => {
        if (!window.confirm(`Remover a imagem "${img.caption || img.original_name}"? Fica registrado no histórico.`)) return;
        router.delete(route('work-orders.images.destroy', { image: img.id }), { preserveScroll: true, preserveState: true });
    };

    if (!podeAnexar && imagens.length === 0) return null;

    return (
        <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
            <div className="mb-3 flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Imagens <span className="ml-1 font-normal normal-case text-slate-500">({imagens.length}/{MAXIMO_IMAGENS})</span>
                </h4>
                {enviando && <span className="text-[11px] text-blue-300">Enviando...</span>}
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {imagens.map((img, i) => (
                    <div key={img.id} className="group relative aspect-square overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
                        <button type="button" onClick={() => setAmpliada(i)} className="h-full w-full" title={img.caption || img.original_name}>
                            <img src={urlImagem(img.id, true)} alt={img.caption || img.original_name} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                        </button>
                        {img.caption && (
                            <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1 pt-4 text-[10px] text-white">{img.caption}</span>
                        )}
                        {podeAnexar && (
                            <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                                <button type="button" onClick={() => { setEditandoLegenda(img.id); setLegenda(img.caption || ''); }} className="rounded bg-black/70 p-1 text-white hover:bg-blue-600" title="Editar legenda">
                                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.232-6.232a2.5 2.5 0 113.536 3.536L12.536 16.5H9V13z" /></svg>
                                </button>
                                <button type="button" onClick={() => remover(img)} className="rounded bg-black/70 p-1 text-white hover:bg-red-600" title="Remover imagem">
                                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                </button>
                            </div>
                        )}
                        {editandoLegenda === img.id && (
                            <div className="absolute inset-0 flex flex-col justify-end gap-1 bg-black/80 p-1.5">
                                <input
                                    autoFocus
                                    maxLength={200}
                                    value={legenda}
                                    onChange={(e) => setLegenda(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); salvarLegenda(img.id); } if (e.key === 'Escape') { e.stopPropagation(); setEditandoLegenda(null); } }}
                                    placeholder="Legenda"
                                    className="w-full rounded border border-slate-600 bg-slate-900 px-1.5 py-1 text-[11px] text-white"
                                />
                                <div className="flex gap-1">
                                    <button type="button" onClick={() => salvarLegenda(img.id)} className="flex-1 rounded bg-blue-600 py-0.5 text-[10px] font-bold text-white">Salvar</button>
                                    <button type="button" onClick={() => setEditandoLegenda(null)} className="flex-1 rounded bg-slate-700 py-0.5 text-[10px] text-slate-200">Cancelar</button>
                                </div>
                            </div>
                        )}
                    </div>
                ))}

                {podeAnexar && restam > 0 && (
                    <button
                        type="button"
                        disabled={enviando}
                        onClick={() => entrada.current?.click()}
                        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
                        onDragLeave={() => setArrastando(false)}
                        onDrop={(e) => { e.preventDefault(); setArrastando(false); enviar(e.dataTransfer.files); }}
                        className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-center transition-colors disabled:cursor-wait disabled:opacity-60 ${arrastando ? 'border-blue-400 bg-blue-500/10 text-blue-200' : 'border-slate-600 text-slate-400 hover:border-blue-500 hover:text-blue-300'}`}
                        title="Clique ou arraste fotos aqui"
                    >
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5V18a2 2 0 002 2h14a2 2 0 002-2v-1.5M12 3v12m0-12l-4 4m4-4l4 4" /></svg>
                        <span className="text-[10px] font-semibold leading-tight">Adicionar<br />({restam} {restam === 1 ? 'vaga' : 'vagas'})</span>
                    </button>
                )}
            </div>

            <input ref={entrada} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => { enviar(e.target.files); e.target.value = ''; }} />
            {erro && <p className="mt-2 text-xs text-red-400">{erro}</p>}

            {ampliada !== null && <Ampliada imagens={imagens} indice={ampliada} setIndice={setAmpliada} onFechar={() => setAmpliada(null)} />}
        </div>
    );
}
