// src/components/ModalCriarEditarEtapa.tsx
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem, SelectSeparator,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { DatePicker } from '@/components/ui/DatePicker'
import type { Responsavel, EtapaDetalhe } from '@/types'

interface ModalCriarEditarEtapaProps {
  open: boolean
  onClose: () => void
  idAcao: string
  responsaveis: Responsavel[]
  onSave: () => void
  onAbrirModalNovoResponsavel: () => void
  etapa?: EtapaDetalhe | null // Adicionado para edição
}

const ID_NENHUM = '__NONE__'

export default function ModalCriarEditarEtapa({
  open,
  onClose,
  idAcao,
  responsaveis = [],
  onSave,
  onAbrirModalNovoResponsavel,
  etapa,
}: ModalCriarEditarEtapaProps) {
  const [descricao, setDescricao] = useState('')
  const [responsavelId, setResponsavelId] = useState(ID_NENHUM)
  const [dataInicio, setDataInicio] = useState<Date | undefined>()
  const [dataFim, setDataFim] = useState<Date | undefined>()
  const [loading, setLoading] = useState(false)
  const [statusPendenteId, setStatusPendenteId] = useState<string>('')

  const isEdit = !!etapa

  // Busca o ID do status "Pendente" de forma dinâmica ao abrir o modal
  useEffect(() => {
    if (!open) return

    async function fetchStatusPendente() {
      const { data, error } = await supabase.from('status_etapa_tipos').select('id').ilike('nome', '%pendente%').single()
      if (error) console.error('Erro ao buscar status pendente:', error)
      else if (data) setStatusPendenteId(data.id)
    }
    fetchStatusPendente()
  }, [open])

  useEffect(() => {
    if (etapa) {
      setDescricao(etapa.etapa_descricao || '')
      setResponsavelId(etapa.id_responsavel || ID_NENHUM)
      setDataInicio(etapa.dt_inicio_etapa ? new Date(etapa.dt_inicio_etapa) : undefined)
      setDataFim(etapa.dt_termino_etapa ? new Date(etapa.dt_termino_etapa) : undefined)
    } else {
      // Resetar para criação
      setDescricao('')
      setResponsavelId(ID_NENHUM)
      setDataInicio(undefined)
      setDataFim(undefined)
    }
  }, [etapa, open])

  async function handleSalvar() {
    if (!descricao.trim()) {
      alert('Descrição da etapa é obrigatória.')
      return
    }

    if (!isEdit && !statusPendenteId) {
      alert('Não foi possível determinar o status inicial da etapa. Tente novamente.')
      setLoading(false)
      return
    }

    setLoading(true)

    if (isEdit && etapa) {
      // Lógica de Edição
      const { error } = await supabase
        .from('etapas')
        .update({
          etapa_descricao: descricao.trim(),
          id_responsavel: responsavelId === ID_NENHUM ? null : responsavelId,
          dt_inicio_etapa: dataInicio?.toISOString().slice(0, 10) ?? null,
          dt_termino_etapa: dataFim?.toISOString().slice(0, 10) ?? null,
        })
        .eq('id', etapa.id)

      if (error) {
        console.error(error)
        alert('Erro ao atualizar a etapa.')
      }
    } else {
      // Lógica de Criação
      const { data, error: orderError } = await supabase.from('etapas').select('etapa_ordem').eq('id_acao', idAcao).order('etapa_ordem', { ascending: false }).limit(1)
      if (orderError) {
        console.error(orderError)
        alert('Erro ao buscar a ordem da última etapa.')
        setLoading(false)
        return
      }
      const novaOrdem = (data?.[0]?.etapa_ordem ?? 0) + 1
      const { error } = await supabase.from('etapas').insert({ id_acao: idAcao, etapa_descricao: descricao.trim(), etapa_ordem: novaOrdem, id_responsavel: responsavelId === ID_NENHUM ? null : responsavelId, id_status_etapa: statusPendenteId, dt_inicio_etapa: dataInicio?.toISOString().slice(0, 10) ?? null, dt_termino_etapa: dataFim?.toISOString().slice(0, 10) ?? null })
      if (error) {
        console.error(error)
        alert('Erro ao salvar a etapa.')
      }
    }

    setLoading(false)
    onSave()
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={isOpen => { if (!isOpen) onClose() }}>
      <DialogContent onInteractOutside={e => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar Etapa' : 'Adicionar Etapa'}</DialogTitle>
          <DialogDescription>
            {isEdit ? 'Atualize os dados da etapa.' : 'Preencha os dados da nova etapa.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label>Descrição</Label>
            <Input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Digite a descrição da etapa" />
          </div>
          <div>
            <Label>Responsável</Label>
            <Select value={responsavelId} onValueChange={setResponsavelId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione um responsável" />
              </SelectTrigger>
              <SelectContent>
                <div className="relative flex w-full cursor-pointer select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground text-blue-600" onClick={onAbrirModalNovoResponsavel}>
                  + Adicionar Novo Responsável
                </div>
                <SelectSeparator />
                <SelectItem value={ID_NENHUM}>Nenhum</SelectItem>
                {(responsaveis ?? []).map(r => (
                  <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Data Início</Label>
              <DatePicker selectedDate={dataInicio} onSelectDate={setDataInicio} />
            </div>
            <div>
              <Label>Data Término</Label>
              <DatePicker selectedDate={dataFim} onSelectDate={setDataFim} />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSalvar} disabled={loading}>{loading ? 'Salvando…' : 'Salvar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
