import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { route } from '../test/fixtures'
import { RouteCard } from './RouteCard'

const base = { timeZone: 'America/Chicago', selected: false, onSelect: () => {} }

describe('RouteCard', () => {
  it('shows distance, duration, risk miles and the recommended badge', () => {
    render(<RouteCard {...base} route={route()} recommendedId="A" />)
    expect(screen.getByText('Recommended')).toBeInTheDocument()
    expect(screen.getByText('100 mi')).toBeInTheDocument()
    expect(screen.getByText('1h 40m')).toBeInTheDocument()
    expect(screen.getByText('5.0 mi')).toBeInTheDocument() // severe
    expect(screen.getByText('15.0 mi')).toBeInTheDocument() // high
    expect(screen.getByText('0.65')).toBeInTheDocument()
    expect(document.querySelector('[data-risk="Severe"]')).not.toBeNull()
  })

  it('flags No Travel routes as unsafe', () => {
    const unsafe = route({ risk: { ...route().risk, status: 'no_travel', max_level: 'No Travel', no_travel_checkpoints: [1] } })
    render(<RouteCard {...base} route={unsafe} recommendedId={null} />)
    expect(screen.getByText(/unsafe · no travel/i)).toBeInTheDocument()
    expect(screen.queryByText('Recommended')).not.toBeInTheDocument()
  })

  it('flags routes with missing forecasts', () => {
    const incomplete = route({ risk: { ...route().risk, status: 'incomplete', unavailable_miles: 40 } })
    render(<RouteCard {...base} route={incomplete} recommendedId={null} />)
    expect(screen.getByText(/incomplete forecast/i)).toBeInTheDocument()
    expect(screen.getByText(/no forecast 40 mi/i)).toBeInTheDocument()
  })

  it('is selectable', async () => {
    const onSelect = vi.fn()
    render(<RouteCard {...base} route={route()} recommendedId="A" onSelect={onSelect} selected />)
    const card = screen.getByRole('button', { pressed: true })
    await userEvent.click(card)
    expect(onSelect).toHaveBeenCalled()
  })
})
