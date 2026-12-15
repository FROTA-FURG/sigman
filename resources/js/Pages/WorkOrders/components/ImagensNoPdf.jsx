import useEstadoSessao from '@/utils/useEstadoSessao';
import { CHAVE_PDF_IMAGENS } from '../lib/os';

/** Preferência "Imagens no PDF" (lembrada na sessão). */
export const useImagensNoPdf = () => useEstadoSessao(CHAVE_PDF_IMAGENS, false);

/** Caixinha "Imagens no PDF": as fotos anexadas vão numa página a mais do PDF da OS. */
export default function ImagensNoPdf({ valor, onChange, quantidade = null }) {
    return (
        <label
            className="flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            title="Incluir as fotos anexadas numa página a mais do PDF"
        >
            <input type="checkbox" checked={valor} onChange={(e) => onChange(e.target.checked)} className="h-3 w-3 rounded border-slate-500 bg-slate-900 text-blue-500 focus:ring-blue-500" />
            Imagens no PDF{quantidade !== null ? ` (${quantidade})` : ''}
        </label>
    );
}
