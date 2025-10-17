import React, { useEffect, useMemo, useState, useCallback } from "react"
import { supabase } from "@/lib/supabaseClient"
import { useAuth } from "@/context/AuthContext"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { GanttChart as GanttIcon, ChevronDown, ChevronUp, Plus } from "lucide-react"
import { toast } from "sonner"
import DetalhesAcaoModal from "@/components/DetalhesAcaoModal"
import ModalCriarEditarAcao from "@/components/ModalCriarEditarAcao"
import ModalCriarEditarEtapa from "@/components/ModalCriarEditarEtapa"
import type { AcaoView, EtapaDetalhe, Responsavel, StatusAcaoTipo, Setor } from "@/types"
import { Gantt, ViewMode, type Task, type Dependency, type OnRelationChange, type OnChangeTasksAction } from "@wamra/gantt-task-react"
import "@wamra/gantt-task-react/dist/style.css"

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const isValidDate = (d: any): d is Date => d instanceof Date && !isNaN(d.getTime())

type EtapaDependency = {
  id: string
  source_etapa_id: string
  target_etapa_id: string
}

export type CustomTask = Task & {
  original?: AcaoView | EtapaDetalhe
  responsavel?: string
  status?: string
  project?: string
}

// ─────────────────────────────────────────────────────────────
// TOOLTIP CUSTOMIZADO
// ─────────────────────────────────────────────────────────────
const CustomTooltipContent: React.FC<{ task: CustomTask }> = ({ task }) => (
  <div className="bg-popover text-popover-foreground rounded-md border p-2 shadow-md min-w-[180px]">
    <strong>{task.name}</strong>
    <div className="text-sm">Responsável: {task.responsavel || "N/A"}</div>
    <div className="text-sm">Status: {task.status || "N/A"}</div>
  </div>
)

// ─────────────────────────────────────────────────────────────
// COMPONENTE PRINCIPAL
// ─────────────────────────────────────────────────────────────
export default function Cronograma() {
  const { user, role, responsavelId } = useAuth()

  // Dados
  const [acoes, setAcoes] = useState<AcaoView[]>([])
  const [etapas, setEtapas] = useState<EtapaDetalhe[]>([])
  const [dependencies, setDependencies] = useState<EtapaDependency[]>([])
  const [responsaveis, setResponsaveis] = useState<Responsavel[]>([])
  const [statusTipos, setStatusTipos] = useState<StatusAcaoTipo[]>([])
  const [setores, setSetores] = useState<Setor[]>([])
  const [loading, setLoading] = useState(true)

  // Filtros/UI
  const [searchQuery, setSearchQuery] = useState("")
  const [filterResponsavel, setFilterResponsavel] = useState("all")
  const [filterStatus, setFilterStatus] = useState("all")
  const [filterSetor, setFilterSetor] = useState("all")
  const [viewMode, setViewMode] = useState<ViewMode>(ViewMode.Month)
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({})

  // Modal
  const [selectedAcao, setSelectedAcao] = useState<AcaoView | null>(null)
  const [etapasModal, setEtapasModal] = useState<EtapaDetalhe[]>([])
  const [loadingEtapasModal, setLoadingEtapasModal] = useState(false)
  const [modalCriarAcaoAberto, setModalCriarAcaoAberto] = useState(false)
  
  const [modalEtapa, setModalEtapa] = useState<{ open: boolean; etapa?: Partial<EtapaDetalhe> | null, idAcao?: string }>({ open: false });


  // ─────────────────────────────────────────────────────────────
  // FETCH DE DADOS
  // ─────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    try {
      let acoesQuery = supabase.from("vw_acoes_detalhadas").select("*")
      if (role && !["admin", "manager"].includes(role)) {
        acoesQuery = acoesQuery.eq("id_responsavel", responsavelId || "00000000-0000-0000-0000-000000000000")
      }

      const { data: acoesRaw, error: e1 } = await acoesQuery
      if (e1) throw e1
      setAcoes(Array.isArray(acoesRaw) ? (acoesRaw as AcaoView[]) : [])

      const { data: etapasData, error: e2 } = await supabase.from("vw_etapas_detalhadas").select("*")
      if (e2) throw e2
      setEtapas((etapasData || []) as EtapaDetalhe[])

      const { data: dependenciesData, error: e3 } = await supabase.from("etapa_dependencies").select("*")
      if (e3) throw e3
      setDependencies(dependenciesData || [])

      const [{ data: rs }, { data: sts }, { data: setrs }] = await Promise.all([
        supabase.from("responsaveis").select("id,nome").order("nome"),
        supabase.from("status_acao_tipos").select("id,nome").order("nome"),
        supabase.from("setores").select("id,nome").order("nome"),
      ])
      if (rs) setResponsaveis(rs as Responsavel[])
      if (sts) setStatusTipos(sts as StatusAcaoTipo[])
      if (setrs) setSetores(setrs as Setor[])
    } catch (err) {
      console.error(err)
      toast.error("Erro ao carregar cronograma.")
    } finally {
      setLoading(false)
    }
  }, [user, role, responsavelId])

  useEffect(() => {
    load()
  }, [load])

  // ─────────────────────────────────────────────────────────────
  // HANDLERS DE EVENTOS DO GANTT
  // ─────────────────────────────────────────────────────────────

  const handleDateChange = async (task: Task) => {
    if (role === "viewer") {
      toast.warning("Você não tem permissão para alterar datas.")
      return
    }
    const customTask = task as CustomTask
    if (role === "user" && customTask.original?.id_responsavel !== responsavelId) {
      toast.warning("Você só pode alterar tarefas pelas quais é responsável.")
      return
    }
    const startDate = task.start.toISOString().slice(0, 10)
    const endDate = task.end.toISOString().slice(0, 10)

    if (task.type === "project") {
      const updates = { dt_inicio_acao: startDate, dt_termino_acao: endDate }
      const { error } = await supabase.from("acoes").update(updates).eq("id", task.id)
      if (error) return toast.error("Falha ao atualizar datas da ação.")
      toast.success("Datas da ação atualizadas.")
      setAcoes(prev => prev.map(a => (a.id === task.id ? { ...a, ...updates } : a)))
    } else {
      const updates = { dt_inicio_etapa: startDate, dt_termino_etapa: endDate }
      const { error } = await supabase.from("etapas").update(updates).eq("id", task.id)
      if (error) return toast.error("Falha ao atualizar datas da etapa.")
      toast.success("Datas da etapa atualizadas.")
      setEtapas(prev => prev.map(e => (e.id === task.id ? { ...e, ...updates } : e)))
    }
  }

  const handleProgressChange = async (task: Task) => {
    if (role === "viewer") {
      toast.warning("Você não tem permissão para alterar o progresso.")
      return
    }
    const customTask = task as CustomTask
    if (role === "user" && customTask.original?.id_responsavel !== responsavelId) {
      toast.warning("Você só pode alterar o progresso das suas tarefas.")
      return
    }
    if (task.type === "project") return
    const updates = { porcentagem_conclusao_etapa: task.progress }
    const { error } = await supabase.from("etapas").update(updates).eq("id", task.id)
    if (error) return toast.error("Falha ao atualizar progresso.")
    toast.success("Progresso atualizado!")
    setEtapas(prev => prev.map(e => (e.id === task.id ? { ...e, ...updates } : e)))
  }

  const handleDependencyDelete = async (from: Task, _i: number, to: Task) => {
    const { error } = await supabase
      .from("etapa_dependencies")
      .delete()
      .match({ source_etapa_id: from.id, target_etapa_id: to.id })
    if (error) return toast.error("Erro ao remover dependência.")
    setDependencies(prev => prev.filter(d => !(d.source_etapa_id === from.id && d.target_etapa_id === to.id)))
    toast.success("Dependência removida.")
  }

  const handleRelationChange: OnRelationChange = async (from, to) => {
    const [fromTask] = from;
    const [toTask] = to;
    const newDep = { source_etapa_id: fromTask.id, target_etapa_id: toTask.id }
    const { data, error } = await supabase.from("etapa_dependencies").insert(newDep).select().single()
    if (error) {
      console.error(error)
      toast.error("Falha ao criar dependência.")
    } else {
      setDependencies(prev => [...prev, data])
      toast.success("Dependência criada!")
    }
  }

  const handleExpanderClick = (task: Task) => {
    if (task.type === "project") {
      setCollapsedProjects(prev => ({ ...prev, [task.id]: !prev[task.id] }));
    }
  };

  const handleTasksChange = async (nextTasks: readonly Task[], action: OnChangeTasksAction) => {
    if (action.type === 'expandState_change') {
      handleExpanderClick(action.payload.changedTask);
      return;
    }
    
    if (action.type === 'move_task_after' || action.type === 'move_task_before') {
      const { task } = (action as any).payload;
      if (!task) return;
      
      if (task.type === 'project') {
          const projects = nextTasks.filter(t => t.type === 'project');
          const updates = projects.map((p, index) => 
            supabase.from('acoes').update({ acao_ordem: index + 1 }).eq('id', p.id)
          );
          const results = await Promise.all(updates);
          if (results.some(res => res.error)) toast.error("Falha ao reordenar as ações.");
          else toast.success("Ações reordenadas!");
      } else if (task.type === 'task' && task.parent) {
          const tasksInProject = nextTasks.filter(t => t.parent === task.parent);
          const updates = tasksInProject.map((t, index) => 
            supabase.from('etapas').update({ etapa_ordem: index + 1 }).eq('id', t.id)
          );
          const results = await Promise.all(updates);
          if (results.some(res => res.error)) toast.error("Falha ao reordenar as etapas.");
          else toast.success("Etapas reordenadas!");
      }
      await load();
      return;
    }
  };

  const handleDoubleClick = (task: Task) => {
    const acaoId = task.type === "project" ? task.id : (task as CustomTask).parent
    if (acaoId) openAcaoModal(acaoId)
  }

  const handleEditTask = (task: Task) => {
    if (task.type === 'project') {
      toast.info("Para editar a Ação, use o módulo de Ações.");
    } else {
      const etapa = etapas.find(e => e.id === task.id);
      if (etapa) {
        setModalEtapa({ open: true, etapa: etapa, idAcao: etapa.id_acao });
      }
    }
  };

  const handleDeleteTask = async (tasksToDelete: readonly (Task | { type: "empty" })[]) => {
    const task = tasksToDelete[0];
    if (!task || task.type === 'empty') return;

    if (task.type === 'project') {
      toast.warning("Não é possível excluir uma Ação (projeto) pelo cronograma.");
      return;
    }

    if (!window.confirm(`Tem certeza que deseja excluir a etapa "${task.name}"?`)) {
      return;
    }

    const { error } = await supabase.from('etapas').delete().eq('id', task.id);

    if (error) {
      toast.error("Falha ao excluir a etapa.");
      console.error(error);
    } else {
      toast.success("Etapa excluída com sucesso!");
      await load();
    }
  };

  const handleAddTask = (task: Task) => {
    setModalEtapa({ open: true, etapa: null, idAcao: task.id });
  };

  // ─────────────────────────────────────────────────────────────
  // ABRIR MODAL DE AÇÃO
  // ─────────────────────────────────────────────────────────────
  const openAcaoModal = async (acaoId: string) => {
    const acao = acoes.find(a => a.id === acaoId)
    if (!acao) return
    setSelectedAcao(acao)
    setLoadingEtapasModal(true)
    try {
      const { data, error } = await supabase
        .from("vw_etapas_detalhadas")
        .select("*")
        .eq("id_acao", acaoId)
        .order("etapa_ordem")
      if (error) throw error
      setEtapasModal(data || [])
    } catch (err) {
      toast.error("Erro ao carregar detalhes da ação.")
    } finally {
      setLoadingEtapasModal(false)
    }
  }

  // ─────────────────────────────────────────────────────────────
  // MONTAGEM DAS TASKS
  // ─────────────────────────────────────────────────────────────
  const tasks: CustomTask[] = useMemo(() => {
    const dependenciesByTarget = new Map<string, string[]>()
    for (const dep of dependencies) {
      const sources = dependenciesByTarget.get(dep.target_etapa_id) || []
      sources.push(dep.source_etapa_id)
      dependenciesByTarget.set(dep.target_etapa_id, sources)
    }

    const matchText = (txt?: string) => !searchQuery || (txt ?? "").toLowerCase().includes(searchQuery.toLowerCase())
    const matchResp = (id?: string | null) => filterResponsavel === "all" || (!!id && id === filterResponsavel)
    const matchSetor = (id?: string | null) => filterSetor === "all" || (!!id && id === filterSetor)
    const statusNameById = new Map(statusTipos.map(s => [s.id, s.nome]))
    const matchStatus = (acaoStatusId?: string | null, etapaStatusNome?: string | null) => {
      if (filterStatus === "all") return true
      if (acaoStatusId) return statusNameById.get(filterStatus) === statusNameById.get(acaoStatusId)
      if (etapaStatusNome) return etapaStatusNome === statusNameById.get(filterStatus)
      return false
    }

    const etapasByAcao = new Map<string, EtapaDetalhe[]>()
    for (const e of etapas) {
      if (!e.id_acao) continue
      const passEtapa = matchText(e.etapa_descricao || "") && matchResp(e.id_responsavel)
      if (!passEtapa) continue
      const list = etapasByAcao.get(e.id_acao) || []
      list.push(e)
      etapasByAcao.set(e.id_acao, list)
    }

    const out: CustomTask[] = []
    for (const a of acoes.sort((x, y) => ((x as any).acao_ordem ?? 0) - ((y as any).acao_ordem ?? 0))) {
      const start = a.dt_inicio_acao ? new Date(a.dt_inicio_acao) : new Date()
      const end = a.dt_termino_acao ? new Date(a.dt_termino_acao) : addDays(start, 1)
      if (!isValidDate(start) || !isValidDate(end)) continue
      const filhos = (etapasByAcao.get(a.id) || []).sort((x, y) => (x.etapa_ordem ?? 0) - (y.etapa_ordem ?? 0))
      const passAcao = matchText(a.acao_descricao || "") && matchResp(a.id_responsavel) && matchSetor(a.id_setor_responsavel) && matchStatus(a.id_status_acao, null)
      if (!passAcao && filhos.length === 0) continue

      const statusAcao = a.nm_status_acao || "Não definido"
      let stylesAcao = { barProgressColor: "#3b82f6", barProgressSelectedColor: "#2563eb" }
      if (statusAcao === "Concluído") stylesAcao = { barProgressColor: "#22c55e", barProgressSelectedColor: "#16a34a" }
      else if (statusAcao === "Atrasado") stylesAcao = { barProgressColor: "#ef4444", barProgressSelectedColor: "#dc2626" }

      out.push({
        id: a.id,
        name: a.acao_descricao,
        start: startOfDay(start),
        end: startOfDay(end),
        progress: a.progresso_percentual || 0,
        type: "project",
        hideChildren: filhos.length > 0 && !!collapsedProjects[a.id],
        styles: stylesAcao,
        original: a,
        responsavel: a.nm_responsavel || undefined,
        status: statusAcao,
      })

      for (const e of filhos) {
        const es = e.dt_inicio_etapa ? new Date(e.dt_inicio_etapa) : start
        const ee = e.dt_termino_etapa ? new Date(e.dt_termino_etapa) : addDays(es, 1)
        if (!isValidDate(es) || !isValidDate(ee)) continue

        const deps: Dependency[] = (dependenciesByTarget.get(e.id) || []).map(src => ({
          sourceId: src,
          sourceTarget: "endOfTask",
          ownTarget: "startOfTask",
        }))

        out.push({
          id: e.id,
          name: e.etapa_descricao,
          start: startOfDay(es),
          end: startOfDay(ee),
          progress: Math.round(e.porcentagem_conclusao_etapa || 0),
          type: "task",
          parent: a.id,
          dependencies: deps,
          styles: { barProgressColor: "#a78bfa", barProgressSelectedColor: "#8b5cf6" },
          original: e,
          responsavel: e.nm_responsavel || undefined,
          status: e.nm_status_etapa || "Não definido",
        })
      }
    }
    return out
  }, [acoes, etapas, dependencies, searchQuery, filterResponsavel, filterSetor, filterStatus, statusTipos, collapsedProjects])

  // ─────────────────────────────────────────────────────────────
  // UI HELPERS
  // ─────────────────────────────────────────────────────────────
  const toggleAll = (collapse: boolean) => {
    const next: Record<string, boolean> = {}
    if (collapse) for (const t of tasks) if (t.type === "project") next[t.id] = true
    setCollapsedProjects(next)
  }

  // ─────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────
  return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Cronograma de Execução</h1>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GanttIcon className="w-6 h-6" />
              Filtros e Visualização
            </div>
            <Button onClick={() => setModalCriarAcaoAberto(true)}>
              <Plus className="w-4 h-4 mr-2" /> Nova Ação
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <Input placeholder="Buscar por ação ou etapa..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            <Select value={filterResponsavel} onValueChange={setFilterResponsavel}>
              <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {responsaveis.map(r => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filterSetor} onValueChange={setFilterSetor}>
              <SelectTrigger><SelectValue placeholder="Setor" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {setores.map(s => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {statusTipos.map(s => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">Visualização:</span>
              <Select value={viewMode} onValueChange={v => setViewMode(v as ViewMode)}>
                <SelectTrigger className="w-[120px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ViewMode.Day}>Dia</SelectItem>
                  <SelectItem value={ViewMode.Week}>Semana</SelectItem>
                  <SelectItem value={ViewMode.Month}>Mês</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => toggleAll(false)}><ChevronUp className="w-4 h-4 mr-2" />Expandir Tudo</Button>
              <Button variant="outline" size="sm" onClick={() => toggleAll(true)}><ChevronDown className="w-4 h-4 mr-2" />Recolher Tudo</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <p className="text-center text-gray-500 py-10">Carregando cronograma…</p>
      ) : tasks.length === 0 ? (
        <p className="text-center text-gray-500 py-10">Nenhum item encontrado com os filtros atuais.</p>
      ) : (
        <div className="border rounded-lg overflow-hidden">
          <Gantt
            tasks={tasks}
            viewMode={viewMode}
            onDateChange={handleDateChange}
            onProgressChange={handleProgressChange}
            onRelationChange={handleRelationChange}
            onArrowDoubleClick={handleDependencyDelete}
            onChangeTasks={handleTasksChange}
            onDelete={handleDeleteTask}
            onEditTaskClick={handleEditTask}
            onAddTaskClick={handleAddTask}
            onDoubleClick={handleDoubleClick}
            TooltipContent={({ task }) => <CustomTooltipContent task={task as CustomTask} />}
            enableDoubleClick={true}
            listCellWidth="250px"
            ganttHeight={650}
          />
        </div>
      )}

      <DetalhesAcaoModal
        open={!!selectedAcao}
        onClose={() => {
          setSelectedAcao(null)
          void load()
        }}
        acao={selectedAcao}
        etapas={etapasModal}
        loadingEtapas={loadingEtapasModal}
        onUpdateEtapaStatus={async () => load()}
      />

      <ModalCriarEditarAcao
        open={modalCriarAcaoAberto}
        onClose={() => setModalCriarAcaoAberto(false)}
        onSave={() => {
          setModalCriarAcaoAberto(false)
          void load()
        }}
      />

      {modalEtapa.open && (
        <ModalCriarEditarEtapa
          open={modalEtapa.open}
          onClose={() => setModalEtapa({ open: false })}
          onSave={() => {
            setModalEtapa({ open: false });
            void load();
          }}
          etapa={modalEtapa.etapa as EtapaDetalhe}
          idAcao={modalEtapa.idAcao}
          responsaveis={responsaveis}
          onAbrirModalNovoResponsavel={() => {
            toast.info("Funcionalidade para criar novo responsável ainda não implementada.")
          }}
        />
      )}
    </div>
  )
}