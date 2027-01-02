import { mt, lt, n2, hm, METODOS_CAIXA } from '../lib/format.js'
import { Meter } from './ui.jsx'

// Resumo de um turno: leituras, crédito, outras vendas, caixa e totais
export function ShiftReadings({ readings, hoses, products, tolManual = 2 }) {
  const temManual = readings.some(r => r.manual_final != null)
  const produtos = []
  readings.forEach(r => { let x = produtos.find(p => p.id === r.product_id); if (!x) produtos.push(x = { id: r.product_id, litros: 0, valor: 0 }); x.litros += Number(r.litros || 0); x.valor += Number(r.valor || 0) })
  return (
    <div className="table-wrap">
      <table className="t compact">
        <thead><tr><th>Mangueira</th><th className="right">Inicial</th><th className="right">Final</th><th className="right">{temManual ? 'Litros (manual)' : 'Litros'}</th><th className="right">Valor</th></tr></thead>
        <tbody>
          {readings.map(r => (
            <tr key={r.id}>
              <td><span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><span className="dot" style={{ background: products[r.product_id]?.cor }} /><b>{hoses[r.hose_id]?.codigo}</b></span><div className="muted" style={{ fontSize: 12 }}>{hoses[r.hose_id]?.bomba} · {products[r.product_id]?.nome}</div></td>
              <td className="right num">{n2(r.leitura_inicial)}{r.manual_inicial != null && r.manual_final != null && <div className="muted" style={{ fontSize: 12 }}>manual {n2(r.manual_inicial)}</div>}</td>
              <td className="right num">{r.leitura_final == null ? <span className="muted">por ler</span> : n2(r.leitura_final)}{r.manual_final != null && <div className="muted" style={{ fontSize: 12 }}>manual {n2(r.manual_final)}</div>}</td>
              <td className="right num">{lt(r.litros)}
                {temManual && (r.manual_final == null ? <div className="muted" style={{ fontSize: 12 }}>manual —</div> : r.manual_inicial == null ? <div className="muted" style={{ fontSize: 12 }}>manual: 1.ª leitura</div> : (
                  <div style={{ fontSize: 12 }} title={`Manual ${n2(r.manual_inicial)} → ${n2(r.manual_final)}`}>
                    <span className="muted">{lt(r.manual_litros)} </span>
                    {r.manual_dif != null && <b className={Math.abs(Number(r.manual_dif)) > tolManual ? 'neg' : Math.abs(Number(r.manual_dif)) > 0.5 ? 'warn-txt' : 'pos'}>({Number(r.manual_dif) > 0 ? '+' : Number(r.manual_dif) < 0 ? '−' : '±'}{n2(Math.abs(Number(r.manual_dif)))})</b>}
                  </div>))}
              </td>
              <td className="right num"><b>{mt(r.valor)}</b>{r.mudancas?.map(c => <div key={c.id} className="muted" style={{ fontSize: 12 }}>preço mudou para {n2(c.preco_depois)} às {hm(c.feito_em)}</div>)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {produtos.map(x => (
            <tr key={x.id} className="sub"><td colSpan={3}><span className="dot" style={{ background: products[x.id]?.cor, marginRight: 6 }} />Total {products[x.id]?.nome}</td><td className="right num">{lt(x.litros)}</td><td className="right num">{mt(x.valor)}</td></tr>
          ))}
          {produtos.length > 1 && <tr className="grand"><td colSpan={3}>Total abastecido</td><td className="right num">{lt(produtos.reduce((a, x) => a + x.litros, 0))}</td><td className="right num">{mt(produtos.reduce((a, x) => a + x.valor, 0))}</td></tr>}
        </tfoot>
      </table>
    </div>
  )
}

export function ShiftTotals({ totals, tipo = 'combustivel' }) {
  const t = totals || {}
  const dif = Number(t.diferenca || 0)
  const bombas = tipo === 'combustivel'
  return (
    <div>
      {bombas && <div className="kv"><span>Vendas nas bombas</span><b className="num">{mt(t.total_bomba)}</b></div>}
      {(!bombas || Number(t.total_outras) !== 0) && <div className="kv"><span>{bombas ? 'Outras vendas' : tipo === 'loja' ? 'Vendas da loja' : tipo === 'oleos' ? 'Vendas de óleos' : tipo === 'gas' ? 'Gás (vendas − vazias compradas)' : 'Serviços'}</span><b className="num">{mt(t.total_outras)}</b></div>}
      {bombas && <div className="kv"><span>Menos: lançamentos a crédito</span><b className="num">− {mt(t.total_credito)}</b></div>}
      <div className="kv"><span>A entregar</span><b className="num">{mt(t.total_esperado)}</b></div>
      <div className="kv"><span>Entregue (numerário, electrónico, Go Fuel e despesas)</span><b className="num">{mt(t.total_declarado)}</b></div>
      <div className="kv total">
        <span>{dif === 0 ? 'Sem diferença' : dif > 0 ? 'Sobra' : 'Falta'}</span>
        <span className={`num ${dif < 0 ? 'neg' : dif > 0 ? 'pos' : ''}`}>{mt(Math.abs(dif))}</span>
      </div>
    </div>
  )
}

export function CashList({ cash, onDelete }) {
  if (!cash.length) return <p className="muted">Nada registado.</p>
  return (
    <table className="t"><tbody>
      {cash.map(c => (
        <tr key={c.id}>
          <td>{METODOS_CAIXA[c.metodo]}{c.tipo === 'despesa' && <span className="tag red" style={{ marginLeft: 6 }}>Despesa</span>}
            {(c.referencia || c.notas) && <div className="muted" style={{ fontSize: 13 }}>{[c.referencia, c.notas].filter(Boolean).join(' — ')}</div>}</td>
          <td className="right num"><b>{mt(c.valor)}</b></td>
          {onDelete && <td className="right" style={{ width: 40 }}><button className="x" onClick={() => onDelete(c)} aria-label="Apagar">✕</button></td>}
        </tr>
      ))}
    </tbody></table>
  )
}
