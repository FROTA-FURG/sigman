<?php

namespace App\Http\Controllers;

use App\Models\Cruise;
use App\Models\Vessel;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * CRUD dos cruzeiros (o agrupador das etapas) na tela de detalhes da embarcação.
 * A leitura vem junto da página (VesselController::show).
 */
class CruiseController extends Controller
{
    public function store(Request $request, Vessel $vessel)
    {
        $this->autorizar($request);
        $dados = $this->validar($request, $vessel);

        $cruise = $vessel->cruises()->create([
            ...$dados,
            'created_by' => $request->user()->id,
            'updated_by' => $request->user()->id,
        ]);

        return back()->with('success', "{$cruise->name} criado. Agora adicione as etapas.");
    }

    public function update(Request $request, Cruise $cruise)
    {
        $this->autorizar($request);
        $cruise->update([...$this->validar($request, $cruise->vessel, $cruise), 'updated_by' => $request->user()->id]);

        return back()->with('success', "{$cruise->name} atualizado.");
    }

    /** Excluir o cruzeiro leva as etapas dele junto (a tela confirma mostrando quantas). */
    public function destroy(Request $request, Cruise $cruise)
    {
        $this->autorizar($request);
        $etapas = $cruise->legs()->count();
        $nome = $cruise->name;
        $cruise->delete();

        return back()->with('success', $etapas > 0 ? "{$nome} excluído, com {$etapas} etapa(s)." : "{$nome} excluído.");
    }

    private function autorizar(Request $request): void
    {
        if (! CruiseLegController::podeEditar($request->user())) {
            abort(403, 'Só dev, coordenador ou engenheiro editam o plano de cruzeiro.');
        }
    }

    private function validar(Request $request, Vessel $vessel, ?Cruise $atual = null): array
    {
        $dados = $request->validate([
            'name' => [
                'required', 'string', 'max:120',
                Rule::unique('cruises', 'name')->where('vessel_id', $vessel->id)->ignore($atual?->id),
            ],
            'year' => 'required|integer|min:2000|max:2100',
            'notes' => 'nullable|string|max:2000',
        ], [
            'name.unique' => 'Esta embarcação já tem um cruzeiro com esse nome.',
        ]);

        $dados['name'] = trim($dados['name']);
        $dados['notes'] = isset($dados['notes']) ? (trim($dados['notes']) ?: null) : null;

        return $dados;
    }
}
