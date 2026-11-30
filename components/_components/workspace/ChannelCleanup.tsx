'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/common/Section'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'

type Member = { _id: string; username?: string; name?: string }
type Result = { id: string; ok: boolean; error?: string }
type Reply = { rooms?: { id: string; name: string }[]; members?: Member[]; protectedIds?: string[]; snapshot?: string; results?: Result[] }

export function ChannelCleanup({ run, busy }: {
  run: (action: string, payload: Record<string, unknown>) => Promise<Reply | null>
  busy: boolean
}) {
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([])
  const [roomId, setRoomId] = useState('')
  const [members, setMembers] = useState<Member[] | null>(null)
  const [keep, setKeep] = useState<Set<string>>(new Set())
  const [protectedIds, setProtected] = useState<string[]>([])
  const [snapshot, setSnapshot] = useState('')
  const [search, setSearch] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<Result[]>([])
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(0)
  const locked = busy || running
  const roomName = rooms.find(r => r.id === roomId)?.name ?? ''
  const removing = (members ?? []).filter(m => !keep.has(m._id) && !protectedIds.includes(m._id))
  const visible = (members ?? []).filter(m => `${m.username ?? ''} ${m.name ?? ''}`.toLowerCase().includes(search.toLowerCase()))

  async function loadMembers() {
    setMembers(null); setSnapshot(''); setResults([]); setError('')
    const data = await run('room_members', { roomId })
    if (!data?.members || !data.snapshot) { setError('Не удалось загрузить участников. Повторите загрузку.'); return }
    setMembers(data.members); setSnapshot(data.snapshot); setProtected(data.protectedIds ?? [])
    setKeep(new Set(data.protectedIds ?? [])); setSearch('')
  }

  async function execute() {
    setRunning(true); setResults([]); setProgress(0); setError('')
    const targets = removing.map(m => m._id)
    const collected: Result[] = []
    try {
      for (let offset = 0; offset < targets.length; offset += 20) {
        const data = await run('remove_selected_members', { roomId, snapshot, removeIds: targets.slice(offset, offset + 20) })
        if (!data?.results) {
          setError('Операция остановлена. Результат последнего запроса может быть неизвестен. Загрузите состав заново перед повтором.')
          break
        }
        collected.push(...data.results); setResults([...collected]); setProgress(collected.length)
      }
    } finally {
      setSnapshot(''); setConfirm(false); setRunning(false)
    }
  }

  return <Section title="Очистка канала" description="Выберите тех, кто должен остаться. Остальные загруженные участники будут исключены только из этого канала; аккаунты сохранятся.">
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Button variant="outline" disabled={locked} onClick={async () => {
          setError(''); setMembers(null); setSnapshot(''); setRoomId(''); setRooms([])
          const data = await run('list_rooms', {})
          if (data?.rooms) setRooms(data.rooms)
          else setError('Не удалось загрузить каналы. Повторите запрос.')
        }}>Загрузить каналы</Button>
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">Канал
          <select className="h-9 rounded-md border bg-background px-3" disabled={locked} value={roomId} onChange={e => {
            setRoomId(e.target.value); setMembers(null); setSnapshot(''); setResults([]); setError('')
          }}><option value="">Выберите канал</option>{rooms.map(r => <option key={r.id} value={r.id}>#{r.name}</option>)}</select>
        </label>
        <Button disabled={locked || !roomId} onClick={loadMembers}>Загрузить всех участников</Button>
      </div>
      {locked && <p role="status" className="text-sm text-muted-foreground">{running ? `Обработано ${progress} из ${removing.length}. Не закрывайте вкладку.` : 'Получаем данные Rocket.Chat…'}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {members !== null && <>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
          <span>Участников: <b>{members.length}</b></span><span>Останутся: <b>{members.length - removing.length}</b></span>
          <span className="text-destructive">Исключить: <b>{removing.length}</b></span>
        </div>
        <Input aria-label="Поиск участников" placeholder="Поиск по имени или логину" value={search} disabled={locked} onChange={e => setSearch(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={locked} onClick={() => setKeep(new Set(members.map(m => m._id)))}>Оставить всех</Button>
          <Button variant="ghost" size="sm" disabled={locked} onClick={() => setKeep(new Set(protectedIds))}>Снять выбор</Button>
        </div>
        <p className="text-xs text-muted-foreground">Галочка означает «оставить». Поиск не изменяет выбор. Текущая учётная запись RC защищена от исключения.</p>
        <div className="max-h-80 divide-y overflow-auto rounded-lg border">
          {visible.map(m => <label key={m._id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/40">
            <input type="checkbox" checked={keep.has(m._id)} disabled={locked || protectedIds.includes(m._id)} onChange={e => {
              const next = new Set(keep); if (e.target.checked) next.add(m._id); else next.delete(m._id); setKeep(next)
            }} />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{m.name || m.username || m._id}</span><span className="text-xs text-muted-foreground">@{m.username || m._id}</span></span>
            <span className="text-xs text-muted-foreground">{protectedIds.includes(m._id) ? 'Вы · остаётся' : keep.has(m._id) ? 'Остаётся' : 'Будет исключён'}</span>
          </label>)}
          {visible.length === 0 && <p className="p-4 text-sm text-muted-foreground">Участников не найдено.</p>}
        </div>
        <Button variant="destructive" disabled={locked || !snapshot || removing.length === 0} onClick={() => { setConfirmation(''); setConfirm(true) }}>Проверить исключение ({removing.length})</Button>
      </>}
      {results.length > 0 && <div className="space-y-2" aria-live="polite">
        <p className="text-sm">Исключены: {results.filter(r => r.ok).length}. Ошибок: {results.filter(r => !r.ok).length}. Для следующей операции загрузите состав заново.</p>
        <div className="max-h-48 overflow-auto rounded-lg border text-sm">{results.map(r => <div key={r.id} className="border-b px-3 py-2">@{members?.find(m => m._id === r.id)?.username || r.id} — {r.ok ? 'Исключён' : r.error || 'Не удалось исключить'}</div>)}</div>
      </div>}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={`Исключить ${removing.length} участников из #${roomName}?`} description="Аккаунты не удаляются. В публичный канал пользователи могут вступить повторно. Проверьте полный список и введите название канала." destructive loading={running} disabled={confirmation !== roomName || !roomName} confirmLabel="Исключить участников" onConfirm={execute}>
        <div className="max-h-48 overflow-auto rounded-md border p-3 text-sm">{removing.map(m => <div key={m._id}>@{m.username || m._id}</div>)}</div>
        <Input aria-label="Название канала для подтверждения" value={confirmation} disabled={running} onChange={e => setConfirmation(e.target.value)} placeholder={roomName} />
      </ConfirmDialog>
    </div>
  </Section>
}
