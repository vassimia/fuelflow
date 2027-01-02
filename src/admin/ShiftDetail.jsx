import { supabase, q } from '../lib/supabase.js'
import { useData } from '../lib/hooks.js'
import { loadShift, getHoses, getProducts, getClients, getProfiles, getSides, getTanks, byId, getSettings, GAS_TIPOS } from '../lib/refs.js'
import { mt, lt, n2, dtt, hm, duration, parseNum, METODOS_CAIXA } from '../lib/format.js'
import { Loading, ErrorNote, Btn, EstadoTag, useAction, confirmar, printDoc, VaretaDif } from '../components/ui.jsx'
import { ShiftReadings, ShiftTotals, CashList } from '../components/ShiftReport.jsx'
import { PhotoButton, AddPhotoButton } from '../components/Photo.jsx'

export default function ShiftDetail({ id, go }) {
  const act = useAction()
  const { data, loading, error, reload } = useData(async () => {
    const [s, hoses, products, clients, profiles, sides, tanks, dips, settings] = await Promise.all([loadShift(id), getHoses(), getProducts(), getClients(), getProfiles(), getSides(), getTanks(),
      q(supabase.from('tank_dips').select('*').eq('shift_id', id).order('id')), getSettings()])
    const gasCounts = s.gas.length || (await q(supabase.from('sides').select('tipo').eq('id', s.shift.side_id).single())).tipo === 'gas'
      ? await q(supabase.from('gas_counts').select('*').eq('shift_id', id).order('id')) : []
    return { ...s, gasCounts, hoses: byId(hoses), products: byId(products), clients: byId(clients), profiles: byId(profiles), sides: byId(sides), tanks: byId(tanks), dips, tol: Number(settings?.tolerancia_vareta ?? 50), tolManual: Number(settings?.tolerancia_manual ?? 2) }
  }, [id])

  if (loading && !data) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  const { shift, readings, credit, other, cash, totals, hoses, products, clients, profiles } = data
  const aberto = shift.estado === 'aberto'
  const litros = readings.reduce((a, r) => a + Number(r.litros), 0)

  const run = async (fn, msg) => { if (await act(fn, msg)) reload() }
  const fechar = () => confirmar('Fechar este turno? Os contadores e o stock dos tanques serão actualizados.') &&
    run(() => q(supabase.rpc('close_shift', { p_shift_id: id })), 'Turno fechado')
  const validar = () => run(() => q(supabase.rpc('validate_shift', { p_shift_id: id })), 'Turno validado')
  const reabrir = () => confirmar('Reabrir o turno? Os contadores voltam aos valores iniciais e o stock é reposto até voltar a fechar.') &&
    run(() => q(supabase.rpc('reopen_shift', { p_shift_id: id })), 'Turno reaberto')
  const editarFinal = (r) => {
    const v = window.prompt(`Leitura final de ${hoses[r.hose_id]?.codigo}`, r.leitura_final ?? r.leitura_inicial)
    const n = parseNum(v)
    if (v == null) return
    if (n == null || n < Number(r.leitura_inicial)) return alert('A leitura final tem de ser um número igual ou maior que a inicial.')
    run(() => q(supabase.from('shift_readings').update({ leitura_final: n }).eq('id', r.id)), 'Leitura guardada')
  }
  const apagar = (table, row, what) => confirmar(`Apagar ${what}?`) &&
    run(() => q(supabase.from(table).delete().eq('id', row.id)), 'Apagado')
  const apagarTurno = async () => {
    const partes = [readings.length && `${readings.length} leituras`, credit.length && `${credit.length} lançamento${credit.length > 1 ? 's' : ''} a crédito`,
      cash.length && `${cash.length} valor${cash.length > 1 ? 'es' : ''} entregue${cash.length > 1 ? 's' : ''}`, other.length && `${other.length} venda${other.length > 1 ? 's' : ''}`,
      (data.services || []).length && `${data.services.length} serviço${data.services.length > 1 ? 's' : ''}/vendas da loja`, data.gas.length && `${data.gas.length} movimento${data.gas.length > 1 ? 's' : ''} de botijas`].filter(Boolean)
    const msg = `Apagar o turno #${shift.id} (${lado}, ${operador})?\n\n` +
      (partes.length ? `Vai apagar também: ${partes.join(', ')}.\n\n` : 'O turno está vazio.\n\n') +
      (aberto ? '' : 'O turno já foi fechado: o stock dos tanques e os contadores das mangueiras voltam ao que eram antes dele.\n\n') +
      'Isto não se pode desfazer.'
    if (!confirmar(msg)) return
    if (await act(() => q(supabase.rpc('delete_shift', { p_shift_id: id })), `Turno #${shift.id} apagado`)) go('turnos')
  }
  const guardarNotas = () => {
    const v = window.prompt('Notas do turno', shift.notas || '')
    if (v != null) run(() => q(supabase.from('shifts').update({ notas: v }).eq('id', id)), 'Notas guardadas')
  }

  const operador = profiles[shift.operador_id]?.nome || '—'
  const lado = data.sides[shift.side_id]?.nome || ''
  const tipo = data.sides[shift.side_id]?.tipo || 'combustivel'
  const services = data.services || []
  const imprimir = () => printDoc(<ShiftDoc {...data} operador={operador} lado={lado} />)

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <Btn variant="ghost" icon="back" className="back-link" onClick={() => go('turnos')}>Turnos</Btn>
        <div className="page-head" style={{ marginBottom: shift.notas || aberto ? 14 : 0 }}>
          <div>
            <div className="row"><h1>{lado} · Turno #{shift.id}</h1><EstadoTag estado={shift.estado} /></div>
            <p>{operador} · {dtt(shift.aberto_em)}{shift.fechado_em ? ` até ${dtt(shift.fechado_em)}` : ' (em curso)'} · {duration(shift.aberto_em, shift.fechado_em)}</p>
          </div>
          <div className="spacer" />
          <div className="actions">
            <Btn variant="secondary" icon="print" onClick={imprimir}>Imprimir</Btn>
            <Btn variant="secondary" icon="edit" onClick={guardarNotas}>Notas</Btn>
            {aberto && <Btn onClick={fechar}>Fechar turno</Btn>}
            {shift.estado === 'fechado' && <Btn variant="secondary" onClick={reabrir}>Reabrir</Btn>}
            {shift.estado === 'fechado' && <Btn icon="check" onClick={validar}>Validar</Btn>}
            {shift.estado === 'validado' && <Btn variant="secondary" onClick={reabrir}>Reabrir</Btn>}
            <Btn variant="ghost" icon="trash" className="danger-txt" onClick={apagarTurno}>Apagar turno</Btn>
          </div>
        </div>
        {shift.notas && <div className="note">{shift.notas}</div>}
        {aberto && <div className="note warn" style={{ marginTop: 8 }}>Turno em curso: os valores abaixo são provisórios. O operador fecha o turno no telemóvel, ou podes fechá-lo aqui.</div>}
      </div>

      <div className="stack" style={{ gap: 18, maxWidth: 1100 }}>
        {services.length > 0 && (
          <section className="panel">
            <div className="panel-head"><h2>{tipo === 'loja' ? 'Vendas da loja' : 'Serviços'}</h2><div className="spacer" /><b className="num">{services.length} · {mt(services.reduce((a, x) => a + Number(x.valor), 0))}</b></div>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Hora</th><th>{tipo === 'loja' ? 'Descrição' : 'Serviço'}</th>{tipo !== 'loja' && <><th>Matrícula</th><th>Feito por</th></>}<th className="right">Valor</th><th /></tr></thead>
              <tbody>{services.map(x => (
                <tr key={x.id}>
                  <td className="num">{hm(x.created_at)}</td><td>{x.descricao}{Number(x.quantidade) !== 1 ? ` × ${n2(x.quantidade)}` : ''}</td>
                  {tipo !== 'loja' && <><td><b>{x.matricula}</b></td><td>{x.feito_por}</td></>}
                  <td className="right num"><b>{mt(x.valor)}</b></td>
                  <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar('area_services', x, 'este registo')}>✕</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        )}

        {(tipo === 'gas' || data.gas.length > 0) && (
          <section className="panel">
            <div className="panel-head"><h2>Botijas de gás</h2><div className="spacer" /><b className="num">{data.gas.length} · {mt(data.gas.reduce((a, m) => a + Number(m.valor), 0))}</b></div>
            {data.gas.length === 0 ? <div className="panel-body muted">Nada registado.</div> : <div className="table-wrap"><table className="t">
              <thead><tr><th>Hora</th><th>Botija</th><th>Movimento</th><th className="right">Qtd.</th><th className="right">Preço</th><th className="right">Valor</th><th /></tr></thead>
              <tbody>{data.gas.map(m => (
                <tr key={m.id}>
                  <td className="num">{hm(m.created_at)}</td><td><b>{products[m.product_id]?.nome}</b></td><td>{GAS_TIPOS[m.tipo]}</td>
                  <td className="right num">{m.quantidade}</td><td className="right num">{n2(m.preco_unit)}</td>
                  <td className={`right num ${Number(m.valor) < 0 ? 'neg' : ''}`}><b>{mt(m.valor)}</b></td>
                  <td style={{ width: 40 }}>{aberto && <button className="x" aria-label="Apagar" onClick={() => apagar('gas_movements', m, 'este movimento')}>✕</button>}</td>
                </tr>
              ))}</tbody>
            </table></div>}
          </section>
        )}
        {data.gasCounts.length > 0 && (
          <section className="panel">
            <div className="panel-head"><h2>Contagem das botijas no fecho</h2></div>
            <table className="t">
              <thead><tr><th>Botija</th><th className="right">Cheias (contadas / sistema)</th><th className="right">Vazias (contadas / sistema)</th></tr></thead>
              <tbody>{data.gasCounts.map(c => (
                <tr key={c.id}>
                  <td><b>{products[c.product_id]?.nome}</b></td>
                  <td className="right num">{c.cheias_contadas} / {c.cheias_sistema} {c.dif_cheias ? <span className="tag red">{c.dif_cheias > 0 ? '+' : ''}{c.dif_cheias}</span> : <span className="pos">certo</span>}</td>
                  <td className="right num">{c.vazias_contadas} / {c.vazias_sistema} {c.dif_vazias ? <span className="tag red">{c.dif_vazias > 0 ? '+' : ''}{c.dif_vazias}</span> : <span className="pos">certo</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </section>
        )}


        </div>
        {tipo === 'combustivel' && <section className="panel">
          <div className="panel-head"><h2>Leituras das mangueiras</h2><div className="spacer" /><span className="num muted">{lt(litros)} no total</span></div>
          <ShiftReadings readings={readings} hoses={hoses} products={products} tolManual={data.tolManual} />
          {aberto && (
            <div className="panel-body row">
              {readings.map(r => <Btn key={r.id} small variant="secondary" icon="edit" onClick={() => editarFinal(r)}>Final {hoses[r.hose_id]?.codigo}</Btn>)}
            </div>
          )}
        </section>}
        {(tipo === 'combustivel' || credit.length > 0) && <section className="panel">
          <div className="panel-head"><h2>Lançamentos a crédito</h2><div className="spacer" /><span className="num muted">{credit.length} lançamento{credit.length === 1 ? '' : 's'}</span></div>
          {credit.length === 0 ? <div className="panel-body muted">Nenhum lançamento neste turno.</div> : (
            <div className="table-wrap"><table className="t compact">
              <thead><tr><th>Cliente</th><th>Requisição · matrícula · motorista</th><th>Produto</th><th className="right">Litros</th><th className="right">Valor</th><th /></tr></thead>
              <tbody>
                {credit.map(c => (
                  <tr key={c.id}>
                    <td><b className="click" onClick={() => go('clientes/' + c.client_id)} style={{ cursor: 'pointer' }}>{clients[c.client_id]?.nome}</b>
                      <div style={{ marginTop: 2 }}>{c.foto_path ? <PhotoButton path={c.foto_path} /> : <span className="nophoto">sem foto</span>}</div></td>
                    <td className="muted" style={{ fontSize: 13 }}>{[c.requisicao && 'Req. ' + c.requisicao, c.matricula, c.motorista].filter(Boolean).join(' · ') || '—'}</td>
                    <td><span className="dot" style={{ background: products[c.product_id]?.cor, marginRight: 6 }} />{products[c.product_id]?.nome}</td>
                    <td className="right num">{n2(c.quantidade)}{products[c.product_id]?.unidade !== 'L' ? ' ' + (products[c.product_id]?.unidade || '') : ''}</td>
                    <td className="right num"><b>{mt(c.total)}</b></td>
                    <td style={{ width: 40 }}>{!c.invoice_id && <button className="x" aria-label="Apagar" onClick={() => apagar('credit_sales', c, 'este lançamento')}>✕</button>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {porProduto(credit, c => c.product_id, c => c.quantidade, c => c.total).map(x => (
                  <tr key={x.id} className="sub"><td colSpan={3}>Total {products[x.id]?.nome}</td><td className="right num">{lt(x.litros)}</td><td className="right num">{mt(x.valor)}</td><td /></tr>
                ))}
                {new Set(credit.map(c => c.product_id)).size > 1 && <tr className="grand"><td colSpan={3}>Total a crédito</td><td className="right num">{lt(credit.reduce((a, c) => a + Number(c.quantidade), 0))}</td><td className="right num">{mt(credit.reduce((a, c) => a + Number(c.total), 0))}</td><td /></tr>}
              </tfoot>
            </table></div>
          )}
        </section>}
        {(tipo === 'oleos' || other.length > 0) && <section className="panel">
          <div className="panel-head"><h2>{tipo === 'oleos' ? 'Vendas de óleos' : 'Outras vendas'}</h2></div>
          <div className="panel-body">
            {other.length === 0 ? <p className="muted">Nenhuma.</p> : (
              <table className="t"><tbody>
                {other.map(o => (
                  <tr key={o.id}>
                    <td>{n2(o.quantidade)} × {products[o.product_id]?.nome}</td>
                    <td className="right num"><b>{mt(o.total)}</b></td>
                    <td style={{ width: 40 }}><button className="x" aria-label="Apagar" onClick={() => apagar('other_sales', o, 'esta venda')}>✕</button></td>
                  </tr>
                ))}
              </tbody></table>
            )}
          </div>
        </section>}
        <section className="panel">
          <div className="panel-head"><h2>Valores recebidos e saídas da caixa</h2><div className="spacer" /><b className="num">{mt(cash.reduce((a, c) => a + Number(c.valor), 0))}</b></div>
          <div className="panel-body"><CashList cash={cash} onDelete={(c) => apagar('cash_entries', c, 'este valor')} /></div>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Fecho de caixa</h2></div>
          <div className="panel-body stack">
            {tipo === 'combustivel' && porProduto(readings, r => r.product_id, r => r.litros, r => r.valor).map(x => (
              <div key={x.id} className="kv sub"><span>{products[x.id]?.nome}: {lt(x.litros)}</span><span className="num">{mt(x.valor)}</span></div>
            ))}
            <ShiftTotals totals={totals} tipo={tipo} />
          </div>
        </section>
        {data.dips.length > 0 && (
          <section className="panel">
            <div className="panel-head"><h2>Vareta no fecho</h2><span className="muted">tolerância {data.tol} L</span></div>
            <table className="t">
              <thead><tr><th>Tanque</th><th className="right">Vareta</th><th className="right">Sistema</th><th className="right">Diferença</th></tr></thead>
              <tbody>{data.dips.map(d => (
                <tr key={d.id}>
                  <td><b>{data.tanks[d.tank_id]?.nome}</b></td>
                  <td className="right num">{lt(d.nivel_medido)}</td>
                  <td className="right num">{lt(d.nivel_sistema)}</td>
                  <td className="right"><VaretaDif dif={d.diferenca} tol={data.tol} /></td>
                </tr>
              ))}</tbody>
            </table>
          </section>
        )}
        {data.switches.length > 0 && (
          <section className="panel">
            <div className="panel-head"><h2>Trocas de tanque neste turno</h2></div>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Hora</th><th>Produto</th><th>Parou</th><th>Começou</th><th className="right">Saíram do que parou</th><th className="right">Sobra (vareta)</th><th>Contadores na troca</th></tr></thead>
              <tbody>{data.switches.map(sw => (
                <tr key={sw.id}>
                  <td className="num">{hm(sw.feito_em)}</td><td>{products[sw.product_id]?.nome}</td>
                  <td>{data.tanks[sw.tank_from]?.nome || '—'}</td><td><b>{data.tanks[sw.tank_to]?.nome}</b></td>
                  <td className="right num">{lt(sw.litros_seg)}</td><td className="right num">{sw.sobra != null ? lt(sw.sobra) : '—'}</td>
                  <td className="muted" style={{ fontSize: 13 }}>{(sw.switch_readings || []).map(r => `${hoses[r.hose_id]?.codigo}: ${n2(r.leitura)}`).join(' · ')}{sw.notas ? ` — ${sw.notas}` : ''}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        )}
    </div>
  )
}

// Soma litros e valor por produto (pela ordem em que aparecem: gasóleo primeiro)
function porProduto(rows, pid, litros, valor) {
  const m = new Map()
  rows.forEach(r => { const k = pid(r); const x = m.get(k) || { id: k, litros: 0, valor: 0 }; x.litros += Number(litros(r) || 0); x.valor += Number(valor(r) || 0); m.set(k, x) })
  return [...m.values()]
}

function ShiftDoc({ shift, readings, credit, other, cash, totals, hoses, products, clients, operador, lado, services = [], gas = [], gasCounts = [] }) {
  return (
    <div className="doc">
      <div className="doc-head"><div><h1>Fecho de turno #{shift.id} — {lado}</h1><div>{operador}</div></div>
        <div style={{ textAlign: 'right' }}>{dtt(shift.aberto_em)}<br />até {dtt(shift.fechado_em)}</div></div>
      {services.length > 0 && <table><thead><tr><th>Hora</th><th>Serviço / venda</th><th>Matrícula</th><th>Feito por</th><th className="r">Valor</th></tr></thead>
        <tbody>{services.map(x => <tr key={x.id}><td>{hm(x.created_at)}</td><td>{x.descricao}</td><td>{x.matricula || ''}</td><td>{x.feito_por || ''}</td><td className="r">{n2(x.valor)}</td></tr>)}</tbody></table>}
      {readings.length > 0 && <table><thead><tr><th>Bomba</th><th>Mangueira</th><th>Produto</th><th className="r">Inicial</th><th className="r">Final</th><th className="r">Litros</th><th className="r">Preço</th><th className="r">Valor</th></tr></thead>
        <tbody>{readings.map(r => <tr key={r.id}><td>{hoses[r.hose_id]?.bomba}</td><td>{hoses[r.hose_id]?.codigo}</td><td>{products[r.product_id]?.nome}</td>
          <td className="r">{n2(r.leitura_inicial)}</td><td className="r">{n2(r.leitura_final)}</td><td className="r">{n2(r.litros)}</td><td className="r">{n2(r.preco)}</td><td className="r">{n2(r.valor)}</td></tr>)}</tbody></table>}
      {credit.length > 0 && <table><thead><tr><th>Crédito — cliente</th><th>Req.</th><th>Matrícula</th><th className="r">Qtd</th><th className="r">Total</th></tr></thead>
        <tbody>{credit.map(c => <tr key={c.id}><td>{clients[c.client_id]?.nome}</td><td>{c.requisicao}</td><td>{c.matricula}</td><td className="r">{n2(c.quantidade)} {products[c.product_id]?.nome}</td><td className="r">{n2(c.total)}</td></tr>)}</tbody></table>}
      {gas.length > 0 && <table><thead><tr><th>Hora</th><th>Botija</th><th>Movimento</th><th className="r">Qtd</th><th className="r">Preço</th><th className="r">Valor</th></tr></thead>
        <tbody>{gas.map(m => <tr key={m.id}><td>{hm(m.created_at)}</td><td>{products[m.product_id]?.nome}</td><td>{GAS_TIPOS[m.tipo]}</td><td className="r">{m.quantidade}</td><td className="r">{n2(m.preco_unit)}</td><td className="r">{n2(m.valor)}</td></tr>)}</tbody></table>}
      {gasCounts.length > 0 && <table><thead><tr><th>Contagem no fecho</th><th className="r">Cheias</th><th className="r">Sistema</th><th className="r">Vazias</th><th className="r">Sistema</th></tr></thead>
        <tbody>{gasCounts.map(c => <tr key={c.id}><td>{products[c.product_id]?.nome}</td><td className="r">{c.cheias_contadas}</td><td className="r">{c.cheias_sistema}</td><td className="r">{c.vazias_contadas}</td><td className="r">{c.vazias_sistema}</td></tr>)}</tbody></table>}
      {other.length > 0 && <table><thead><tr><th>Outras vendas</th><th className="r">Qtd</th><th className="r">Total</th></tr></thead>
        <tbody>{other.map(o => <tr key={o.id}><td>{products[o.product_id]?.nome}</td><td className="r">{n2(o.quantidade)}</td><td className="r">{n2(o.total)}</td></tr>)}</tbody></table>}
      <table><thead><tr><th>Valores entregues</th><th className="r">Valor</th></tr></thead>
        <tbody>{cash.map(c => <tr key={c.id}><td>{METODOS_CAIXA[c.metodo]}{c.tipo === 'despesa' ? ' (despesa)' : ''} {c.referencia || ''} {c.notas || ''}</td><td className="r">{n2(c.valor)}</td></tr>)}</tbody></table>
      <table style={{ width: '50%', marginLeft: 'auto' }}><tbody>
        {readings.length > 0 && <tr><td>Vendas nas bombas</td><td className="r">{n2(totals.total_bomba)}</td></tr>}
        <tr><td>{readings.length > 0 ? 'Outras vendas' : 'Serviços / vendas'}</td><td className="r">{n2(totals.total_outras)}</td></tr>
        <tr><td>Crédito</td><td className="r">− {n2(totals.total_credito)}</td></tr>
        <tr><td><b>A entregar</b></td><td className="r"><b>{n2(totals.total_esperado)}</b></td></tr>
        <tr><td>Entregue</td><td className="r">{n2(totals.total_declarado)}</td></tr>
        <tr><td><b>Diferença</b></td><td className="r"><b>{n2(totals.diferenca)}</b></td></tr>
      </tbody></table>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 50 }}>
        <div>Operador: ______________________</div><div>Gerente: ______________________</div>
      </div>
    </div>
  )
}

export { ShiftDoc }
