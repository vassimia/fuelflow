import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { getProducts, getTanks, getProfiles, getSides, byId, ICONE_AREA, TIPOS_AREA, getSettings, getHoses } from '../lib/refs.js'
import { mt, lt, n0, dt, hm, duration, addDays, today, monthStart, toISODate , dayStart, dayEnd } from '../lib/format.js'
import { diasDesdeCopia } from '../lib/backup.js'
import { PageHead, Loading, ErrorNote, Empty, Btn, Icon } from '../components/ui.jsx'
import TankBar from '../components/TankBar.jsx'

export default function Dashboard({ go }) {
  const copiaDias = diasDesdeCopia()
  const { data, loading, error, reload } = useData(async () => {
    const since = addDays(today(), -6)
    const [products, tanks, profiles, balances, openShifts, recent, monthShifts, sides, dips, settings, semPreco] = await Promise.all([
      getProducts(), getTanks(), getProfiles(),
      q(supabase.from('client_balances').select('*').gt('saldo', 0).neq('modalidade', 'pre').order('saldo', { ascending: false })),
      q(supabase.from('shifts').select('*').eq('estado', 'aberto').order('aberto_em')),
      q(supabase.from('shifts').select('id, fechado_em, total_bomba, total_outras, total_credito').neq('estado', 'aberto').gte('fechado_em', dayStart(since))),
      q(supabase.from('shifts').select('diferenca').neq('estado', 'aberto').gte('fechado_em', dayStart(monthStart()))),
      getSides(),
      q(supabase.from('tank_dips').select('*').gte('medido_em', dayStart(addDays(today(), -2))).order('medido_em', { ascending: false })),
      getSettings(),
      q(supabase.from('tank_deliveries').select('id').is('preco_custo', null).gte('data', addDays(today(), -90))),
    ])
    const gasDif = await q(supabase.from('gas_counts').select('shift_id, product_id, dif_cheias, dif_vazias').gte('created_at', dayStart(addDays(today(), -3)))
      .or('dif_cheias.neq.0,dif_vazias.neq.0')).catch(() => [])
    const ids = recent.map(s => s.id)
    const readings = ids.length ? await q(supabase.from('shift_readings').select('shift_id, hose_id, product_id, litros, valor, manual_dif').in('shift_id', ids)) : []
    const hosesAll = byId(await getHoses())
    return { products, tanks, profiles: byId(profiles), balances, openShifts, recent, readings, monthShifts, sides, dips, hosesAll, semPreco, gasDif, tol: Number(settings?.tolerancia_vareta ?? 50), tolManual: Number(settings?.tolerancia_manual ?? 2) }
  })

  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const { products, tanks, profiles, balances, openShifts, recent, readings, monthShifts, sides } = data
  const prodById = byId(products)
  const fuels = products.filter(p => p.tipo === 'combustivel')

  // Últimos 7 dias por data de fecho
  const shiftDay = Object.fromEntries(recent.map(s => [s.id, toISODate(s.fechado_em)]))
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), -i))
  const grid = Object.fromEntries(days.map(d => [d, { valor: 0, litros: {} }]))
  for (const r of readings) {
    const d = grid[shiftDay[r.shift_id]]
    if (!d) continue
    d.litros[r.product_id] = (d.litros[r.product_id] || 0) + Number(r.litros)
  }
  for (const s of recent) {
    const d = grid[toISODate(s.fechado_em)]
    if (d) d.valor += Number(s.total_bomba) + Number(s.total_outras)
  }
  const hoje = grid[today()]
  const litrosHoje = Object.values(hoje.litros).reduce((a, b) => a + b, 0)
  const divida = balances.reduce((a, b) => a + Number(b.saldo), 0)
  const difMes = monthShifts.reduce((a, b) => a + Number(b.diferenca), 0)
  const lowTanks = tanks.filter(t => t.activo && Number(t.nivel_actual) <= Number(t.nivel_minimo))

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHead title="Painel" sub={new Date().toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })}>
        <Btn variant="secondary" onClick={reload}>Actualizar</Btn>
      </PageHead>

      <div className="figures">
        <div><div className="v">{mt(hoje.valor)}</div><div className="l">Vendas hoje (turnos fechados)</div></div>
        <div><div className="v">{lt(litrosHoje)}</div><div className="l">Litros vendidos hoje</div></div>
        <div><div className="v">{mt(divida)}</div><div className="l">Dívida de clientes</div></div>
        <div><div className={`v ${difMes < 0 ? 'neg' : ''}`}>{mt(difMes)}</div><div className="l">Diferenças de caixa este mês</div></div>
      </div>

      {(copiaDias == null || copiaDias >= 7) && (
        <div className="note warn tank-warn"><Icon name="download" /><div style={{ flex: 1 }}><b>{copiaDias == null ? 'Ainda não fizeste uma cópia de segurança.' : `A última cópia de segurança foi há ${copiaDias} dias.`}</b> Descarrega uma cópia dos dados pelo menos uma vez por semana.</div><Btn small onClick={() => go('config/copia')}>Fazer cópia</Btn></div>
      )}
      {(() => {
        const vistos = new Set(), fora = []
        for (const d of data.dips) { if (vistos.has(d.tank_id) || d.ajustar) continue; vistos.add(d.tank_id); if (Math.abs(Number(d.diferenca)) > data.tol) fora.push(d) }
        return fora.length > 0 && (
          <div className="note err tank-warn"><Icon name="alert" /><div style={{ flex: 1 }}><b>Vareta fora da tolerância ({data.tol} L):</b> {fora.map(d => `${data.tanks.find(t => t.id === d.tank_id)?.nome} ${Number(d.diferenca) > 0 ? '+' : ''}${lt(d.diferenca)}`).join(' · ')}</div><Btn small onClick={() => go('stock')}>Ver medições</Btn></div>
        )
      })()}
      {(() => {
        const desde = Date.now() - 3 * 86400000
        const recentes = new Set(data.recent.filter(s => new Date(s.fechado_em).getTime() >= desde).map(s => s.id))
        const fora = data.readings.filter(r => recentes.has(r.shift_id) && r.manual_dif != null && Math.abs(Number(r.manual_dif)) > data.tolManual)
        return fora.length > 0 && (
          <div className="note warn tank-warn"><Icon name="alert" /><div style={{ flex: 1 }}><b>Manual e electrónico não batem ({data.tolManual} L):</b> {fora.map(r => `${data.hosesAll[r.hose_id]?.codigo} turno #${r.shift_id} ${Number(r.manual_dif) > 0 ? '+' : ''}${lt(r.manual_dif)}`).join(' · ')}</div><Btn small onClick={() => go('turnos/' + fora[0].shift_id)}>Ver turno</Btn></div>
        )
      })()}
      {data.gasDif.length > 0 && (
        <div className="note err tank-warn"><Icon name="gas" /><div style={{ flex: 1 }}><b>Botijas de gás não batem no fecho:</b> {data.gasDif.map(c => `${prodById[c.product_id]?.nome} turno #${c.shift_id}${c.dif_cheias ? ` cheias ${c.dif_cheias > 0 ? '+' : ''}${c.dif_cheias}` : ''}${c.dif_vazias ? ` vazias ${c.dif_vazias > 0 ? '+' : ''}${c.dif_vazias}` : ''}`).join(' · ')}</div><Btn small onClick={() => go('turnos/' + data.gasDif[0].shift_id)}>Ver turno</Btn></div>
      )}
      {data.semPreco.length > 0 && (
        <div className="note warn tank-warn"><Icon name="tank" /><div style={{ flex: 1 }}><b>{data.semPreco.length === 1 ? '1 recepção de combustível' : `${data.semPreco.length} recepções de combustível`} sem preço de compra.</b> Sem o preço, a margem do combustível fica incompleta.</div><Btn small onClick={() => go('stock')}>Pôr preços</Btn></div>
      )}
      {lowTanks.length > 0 && (
        <div className="note warn tank-warn"><Icon name="alert" /><div><b>Abaixo do nível mínimo:</b> {lowTanks.map(t => `${t.nome} (${lt(t.nivel_actual)})`).join(', ')}</div></div>
      )}

      <section className="panel">
        <div className="panel-head"><h2>Áreas agora</h2><span className="muted">{openShifts.length} {openShifts.length === 1 ? 'turno aberto' : 'turnos abertos'}</span><div className="spacer" /><Btn small variant="ghost" onClick={() => go('turnos')}>Ver turnos</Btn></div>
        <div className="area-tiles">
          {sides.filter(x => x.activo).map(side => {
            const s = openShifts.find(o => o.side_id === side.id)
            const Tile = s ? 'button' : 'div'
            return (
              <Tile key={side.id} className={`area-tile ${s ? 'busy' : ''}`} onClick={s ? () => go('turnos/' + s.id) : undefined}>
                <span className="area-ico"><Icon name={ICONE_AREA[side.tipo] || 'pump'} size={20} /></span>
                <span style={{ minWidth: 0 }}>
                  <b>{side.nome}</b>
                  {s ? <><small style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{profiles[s.operador_id]?.nome || '—'} · {duration(s.aberto_em)}</small><small>Turno #{s.id} desde {hm(s.aberto_em)}</small></>
                    : <small>{TIPOS_AREA[side.tipo]} · sem turno</small>}
                </span>
              </Tile>
            )
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Tanques</h2><div className="spacer" /><Btn small variant="ghost" onClick={() => go('stock')}>Gerir tanques</Btn></div>
        <div className="panel-body stack" style={{ gap: 18 }}>
          {tanks.filter(t => t.activo).length === 0 ? <Empty title="Sem tanques registados" action={<Btn small onClick={() => go('stock')}>Registar tanque</Btn>} /> :
            sides.filter(x => x.tipo === 'combustivel').map(side => {
              const ts = tanks.filter(t => t.activo && t.side_id === side.id)
              if (!ts.length) return null
              return <div key={side.id} className="stack" style={{ gap: 10 }}><h3>{side.nome}</h3><div className="tank-grid">{ts.map(t => <TankBar key={t.id} tank={t} product={prodById[t.product_id]} />)}</div></div>
            })}
        </div>
      </section>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <section className="panel">
          <div className="panel-head"><h2>Últimos 7 dias</h2></div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Dia</th>{fuels.map(p => <th key={p.id} className="right">{p.nome}</th>)}<th className="right">Vendas</th></tr></thead>
              <tbody>
                {days.map(d => (
                  <tr key={d}>
                    <td>{d === today() ? 'Hoje' : dt(d)}</td>
                    {fuels.map(p => <td key={p.id} className="right num">{grid[d].litros[p.id] ? n0(grid[d].litros[p.id]) + ' L' : '—'}</td>)}
                    <td className="right num">{grid[d].valor ? mt(grid[d].valor) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Maiores devedores</h2><div className="spacer" /><Btn small variant="ghost" onClick={() => go('clientes')}>Todos os clientes</Btn></div>
          {balances.length === 0 ? <Empty title="Nenhum cliente em dívida" /> : (
            <table className="t"><tbody>
              {balances.slice(0, 6).map(c => {
                const over = Number(c.limite_credito) > 0 && Number(c.saldo) > Number(c.limite_credito)
                return (
                  <tr key={c.id} className="click" onClick={() => go('clientes/' + c.id)}>
                    <td><b>{c.nome}</b>{over && <div className="neg" style={{ fontSize: 13 }}>Acima do limite de {mt(c.limite_credito)}</div>}</td>
                    <td className="right num"><b>{mt(c.saldo)}</b></td>
                  </tr>
                )
              })}
            </tbody></table>
          )}
        </section>
      </div>
    </div>
  )
}
