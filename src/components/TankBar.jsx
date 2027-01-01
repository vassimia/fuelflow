import { lt, n0 } from '../lib/format.js'

// Cartão do tanque com medidor vertical (como a vareta): nível, mínimo e se está a trabalhar
export default function TankBar({ tank, product, children }) {
  const cap = Number(tank.capacidade) || 0
  const lvl = Number(tank.nivel_actual) || 0
  const min = Number(tank.nivel_minimo || 0)
  const pct = cap > 0 ? Math.max(0, Math.min(100, (lvl / cap) * 100)) : 0
  const minPct = cap > 0 ? Math.min(100, (min / cap) * 100) : 0
  const low = lvl <= min
  const activo = tank.estado === 'activo'
  const cor = low ? 'var(--red)' : (product?.cor || 'var(--blue)')
  return (
    <div className={`tankc ${activo ? 'on' : 'parado'}`} style={tank.activo === false ? { opacity: .55 } : undefined}>
      <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={lvl} aria-label={`Nível ${tank.nome}`}>
        <i style={{ height: pct + '%', background: cor }} />
        {minPct > 0 && <s style={{ bottom: minPct + '%' }} title={`Mínimo ${lt(min)}`} />}
      </div>
      <div className="tankc-info">
        <div className="tankc-name"><b>{tank.nome}</b>{activo ? <span className="tag validado">A trabalhar</span> : <span className="tag">Parado</span>}</div>
        <span className="muted" style={{ fontSize: 13 }}><span className="dot" style={{ background: product?.cor || 'var(--muted)', marginRight: 6 }} />{product?.nome}{cap > 0 ? ` · ${Math.round(pct)}%` : ''}</span>
        <div className={`tankc-lvl num ${low ? 'neg' : ''}`}><b>{lt(lvl)}</b>{cap > 0 && <span> / {n0(cap)} L</span>}</div>
      </div>
      {children && <div className="tankc-actions">{children}</div>}
    </div>
  )
}
