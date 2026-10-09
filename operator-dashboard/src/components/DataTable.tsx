'use client'

import { t } from '@/lib/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown, Search, Rows2, Rows3 } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Dense, sortable table for operational lists.
 *
 * A dispatcher with 1–20 trucks can read cards. A dispatcher with 100 cannot:
 * a three-across card grid puts 34 rows of scroll between them and the driver
 * they are looking for, with no way to sort by who needs attention, no search,
 * and no way to compare two drivers without scrolling between them.
 *
 * The defaults here are chosen for that reader:
 *  - rows are 40px at comfortable, 32px at compact, so 20–30 fit on a screen
 *  - the header sticks, because the twentieth row still needs its column names
 *  - numbers are tabular and right-aligned, so magnitudes line up down a column
 *  - sorting is on the header, not hidden in a menu
 *  - arrow keys move the active row and Enter opens it; a dispatcher clearing a
 *    queue should not need the mouse
 *  - `attention` marks rows that need action, and they can be floated to the top
 */

export interface Column<T> {
  key: string
  header: string
  /** Cell contents. */
  render: (row: T) => React.ReactNode
  /** Sort value. Omit to make the column unsortable. */
  sortValue?: (row: T) => string | number
  /** Right-aligns and applies tabular numerals. */
  numeric?: boolean
  /** Tailwind width class, e.g. 'w-32'. */
  width?: string
  /** Hidden below lg, for columns that matter less on a laptop. */
  secondary?: boolean
}

interface DataTableProps<T> {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  onRowClick?: (row: T) => void
  /** Free-text search haystack for a row. */
  searchText?: (row: T) => string
  searchPlaceholder?: string
  /** Rows needing action; can be floated to the top and get a left marker. */
  attention?: (row: T) => boolean
  attentionLabel?: string
  loading?: boolean
  emptyTitle?: string
  emptyHint?: string
  /** Rendered between the search box and the density toggle. */
  toolbar?: React.ReactNode
}

type Dir = 'asc' | 'desc'

export default function DataTable<T>({
  rows, columns, rowKey, onRowClick, searchText, searchPlaceholder = t('Search…'),
  attention, attentionLabel = t('Needs attention'), loading, emptyTitle = t('Nothing here'),
  emptyHint, toolbar,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [dir, setDir] = useState<Dir>('asc')
  const [compact, setCompact] = useState(false)
  const [attentionFirst, setAttentionFirst] = useState(true)
  const [active, setActive] = useState(-1)
  const bodyRef = useRef<HTMLDivElement>(null)

  const attentionCount = useMemo(
    () => (attention ? rows.filter(attention).length : 0),
    [rows, attention],
  )

  const visible = useMemo(() => {
    let out = rows
    if (query.trim() && searchText) {
      const q = query.toLowerCase()
      out = out.filter(r => searchText(r).toLowerCase().includes(q))
    }
    const col = columns.find(c => c.key === sortKey)
    if (col?.sortValue) {
      const mul = dir === 'asc' ? 1 : -1
      out = [...out].sort((a, b) => {
        const av = col.sortValue!(a), bv = col.sortValue!(b)
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mul
        return String(av).localeCompare(String(bv)) * mul
      })
    }
    if (attention && attentionFirst) {
      out = [...out].sort((a, b) => Number(attention(b)) - Number(attention(a)))
    }
    return out
  }, [rows, query, searchText, columns, sortKey, dir, attention, attentionFirst])

  // Reset the cursor when the visible set changes under it.
  useEffect(() => { setActive(-1) }, [query, sortKey, dir, attentionFirst])

  const toggleSort = useCallback((key: string) => {
    setSortKey(prev => {
      if (prev !== key) { setDir('asc'); return key }
      setDir(d => (d === 'asc' ? 'desc' : 'asc'))
      return key
    })
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(i => Math.min(i + 1, visible.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && active >= 0 && onRowClick) {
      e.preventDefault()
      onRowClick(visible[active])
    }
  }

  useEffect(() => {
    if (active < 0) return
    bodyRef.current?.querySelector(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const rowH = compact ? 'h-10' : 'h-[52px]'
  const cellPad = compact ? 'px-3' : 'px-4'

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border shrink-0 flex-wrap">
        {searchText && (
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-t-subtle pointer-events-none" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="w-full bg-card border border-border rounded-lg pl-8 pr-3 py-2 text-[15px] text-t-primary outline-none focus:border-accent/60"
            />
          </div>
        )}

        {toolbar}

        {attention && attentionCount > 0 && (
          <button
            type="button"
            onClick={() => setAttentionFirst(v => !v)}
            aria-pressed={attentionFirst}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[14.5px] font-medium border transition-colors',
              attentionFirst
                ? 'bg-warning/10 text-warning border-warning/30'
                : 'text-t-muted border-border hover:text-t-primary',
            )}
          >
            <span className="w-[7px] h-[7px] rounded-full bg-warning" />
            {attentionCount} {attentionLabel}
          </button>
        )}

        <div className="ml-auto flex items-center gap-1">
          <span className="text-[13.5px] text-t-subtle tabular-nums mr-1">
            {visible.length}{visible.length !== rows.length && ` ${t('of')} ${rows.length}`}
          </span>
          <button
            type="button"
            onClick={() => setCompact(c => !c)}
            aria-label={compact ? t('Comfortable rows') : t('Compact rows')}
            title={compact ? t('Comfortable rows') : t('Compact rows')}
            className="p-1.5 rounded text-t-subtle hover:text-t-primary hover:bg-raised transition-colors"
          >
            {compact ? <Rows3 size={14} /> : <Rows2 size={14} />}
          </button>
        </div>
      </div>

      {/* Table */}
      <div ref={bodyRef} className="flex-1 overflow-auto min-h-0" onKeyDown={onKeyDown} tabIndex={0}>
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10">
            <tr className="bg-bg/85 backdrop-blur">
              {attention && <th className="w-5 p-0 border-b border-border" aria-hidden />}
              {columns.map(col => {
                const sorted = sortKey === col.key
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={sorted ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={cn(
                      'text-[13.5px] font-medium text-t-subtle border-b border-border whitespace-nowrap',
                      cellPad, 'py-2.5',
                      col.numeric ? 'text-right' : 'text-left',
                      col.width,
                      col.secondary && 'hidden lg:table-cell',
                    )}
                  >
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-t-primary transition-colors',
                          col.numeric && 'flex-row-reverse',
                          sorted && 'text-accent',
                        )}
                      >
                        {col.header}
                        {sorted
                          ? (dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)
                          : <ChevronsUpDown size={11} className="opacity-40" />}
                      </button>
                    ) : col.header}
                  </th>
                )
              })}
            </tr>
          </thead>

          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className={rowH}>
                  {attention && <td className="p-0" />}
                  {columns.map(col => (
                    <td key={col.key} className={cn(cellPad, 'py-1.5', col.secondary && 'hidden lg:table-cell')}>
                      <div className="h-3 rounded bg-raised animate-pulse" style={{ width: `${40 + ((i * 17 + col.key.length * 7) % 45)}%` }} />
                    </td>
                  ))}
                </tr>
              ))
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (attention ? 1 : 0)} className="py-16 text-center">
                  <p className="font-display text-[24px] text-t-primary">{emptyTitle}</p>
                  {emptyHint && <p className="text-[15px] text-t-subtle mt-1">{emptyHint}</p>}
                </td>
              </tr>
            ) : (
              visible.map((row, i) => {
                const needs = attention?.(row) ?? false
                return (
                  <tr
                    key={rowKey(row)}
                    data-idx={i}
                    onClick={() => onRowClick?.(row)}
                    onMouseEnter={() => setActive(i)}
                    aria-selected={active === i}
                    className={cn(
                      rowH, 'border-b border-border/70 last:border-b-0 transition-colors',
                      onRowClick && 'cursor-pointer',
                      active === i ? 'bg-raised' : 'hover:bg-raised/60',
                    )}
                  >
                    {attention && (
                      <td className="p-0">
                        <div className={cn('mx-auto w-[7px] h-[7px] rounded-full', needs ? 'bg-warning' : 'bg-transparent')} />
                      </td>
                    )}
                    {columns.map(col => (
                      <td
                        key={col.key}
                        className={cn(
                          cellPad, 'py-1.5 text-[15px] text-t-primary',
                          col.numeric && 'text-right tabular-nums',
                          col.secondary && 'hidden lg:table-cell',
                        )}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
