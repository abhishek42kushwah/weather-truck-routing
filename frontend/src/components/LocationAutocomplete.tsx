import { useId, useState } from 'react'
import { useGeocode } from '../api/hooks'
import type { Place } from '../api/types'
import { useDebouncedValue } from '../lib/useDebouncedValue'
import { Spinner } from './ui/Spinner'

interface Props {
  label: string
  value: Place | null
  onChange: (place: Place | null) => void
  error?: string
  placeholder?: string
  marker: 'origin' | 'destination'
}

export function LocationAutocomplete({ label, value, onChange, error, placeholder, marker }: Props) {
  const id = useId()
  const listId = `${id}-list`
  const [text, setText] = useState(value?.label ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const debounced = useDebouncedValue(text, 300)
  const searching = open && !value && debounced.trim().length >= 3
  const { data: results = [], isFetching, isError, isPlaceholderData } = useGeocode(searching ? debounced : '')

  // Keep the input in sync when the parent supplies a place (e.g. a shared trip loads).
  const [syncedLabel, setSyncedLabel] = useState(value?.label)
  if (value?.label !== syncedLabel) {
    setSyncedLabel(value?.label)
    if (value) setText(value.label)
  }

  const choose = (place: Place) => {
    onChange(place)
    setText(place.label)
    setOpen(false)
  }

  const showList = searching && (results.length > 0 || isError || (!isFetching && debounced === text))

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showList || results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (a + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (a - 1 + results.length) % results.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // Suggestions still on screen from the previous query must not be picked for the new text.
      const place = isPlaceholderData || debounced !== text ? undefined : results[active]
      if (place) choose(place)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-600">
        {label}
      </label>
      <div className="relative">
        <span
          className={`absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full ring-2 ring-white ${
            marker === 'origin' ? 'bg-slate-900' : 'bg-brand-600'
          }`}
          aria-hidden
        />
        <input
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${id}-option-${active}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          autoComplete="off"
          className={`w-full rounded-lg border bg-white py-2 pl-8 pr-8 text-sm shadow-sm outline-none transition focus:ring-2 ${
            error ? 'border-red-400 focus:ring-red-200' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100'
          }`}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setActive(0)
            setOpen(true)
            if (value) onChange(null)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
        />
        {isFetching && searching && (
          <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        )}
      </div>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-[1100] mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg"
        >
          {isError && <li className="px-3 py-2 text-red-600">Location search is unavailable. Try again.</li>}
          {!isError && results.length === 0 && <li className="px-3 py-2 text-slate-500">No matching places.</li>}
          {results.map((place, i) => (
            <li
              key={`${place.lat},${place.lon}`}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-brand-50 text-brand-700' : 'text-slate-700'}`}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(place)
              }}
              onMouseEnter={() => setActive(i)}
            >
              {place.label}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
