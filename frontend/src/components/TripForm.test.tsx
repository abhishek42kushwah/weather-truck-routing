import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery } from '../test/render'
import { TripForm } from './TripForm'

afterEach(() => vi.restoreAllMocks())

function mockGeocoder() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('q=Chic')) return jsonResponse({ data: [{ label: 'Chicago, Illinois', lat: 41.88, lon: -87.63 }] })
    if (url.includes('q=Denv')) return jsonResponse({ data: [{ label: 'Denver, Colorado', lat: 39.74, lon: -104.99 }] })
    return jsonResponse({ data: [] })
  })
}

async function pickPlace(user: ReturnType<typeof userEvent.setup>, label: string, text: string, option: string) {
  await user.type(screen.getByLabelText(label), text)
  await user.click(await screen.findByRole('option', { name: option }, { timeout: 2000 }))
}

describe('TripForm', () => {
  it('shows validation messages and does not submit an empty form', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithQuery(<TripForm isPending={false} onSubmit={onSubmit} />)
    await user.click(screen.getByRole('button', { name: /find safest route/i }))
    expect(screen.getByText(/choose an origin/i)).toBeInTheDocument()
    expect(screen.getByText(/choose a destination/i)).toBeInTheDocument()
    expect(screen.getByText(/enter the load weight/i)).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejects a non-positive load weight', async () => {
    const user = userEvent.setup()
    renderWithQuery(<TripForm isPending={false} onSubmit={vi.fn()} />)
    await user.type(screen.getByLabelText(/load weight/i), '0')
    await user.click(screen.getByRole('button', { name: /find safest route/i }))
    expect(screen.getByText(/greater than 0 lb/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/load weight/i)).toHaveAttribute('aria-invalid', 'true')
  })

  it('submits a valid trip using autocomplete selections and the chosen interval', async () => {
    mockGeocoder()
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithQuery(<TripForm isPending={false} onSubmit={onSubmit} />)

    await pickPlace(user, 'Origin', 'Chic', 'Chicago, Illinois')
    await pickPlace(user, 'Destination', 'Denv', 'Denver, Colorado')
    await user.type(screen.getByLabelText(/load weight/i), '42000')
    await user.click(screen.getByRole('button', { name: '10 mi' }))
    await user.click(screen.getByRole('button', { name: /find safest route/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    const request = onSubmit.mock.calls[0]![0]
    expect(request).toMatchObject({
      origin: { label: 'Chicago, Illinois', lat: 41.88, lon: -87.63 },
      destination: { label: 'Denver, Colorado' },
      load_lb: 42000,
      interval_mi: 10,
    })
    expect(request.departure_local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/)
  })

  it('does not pick a stale suggestion when Enter is pressed right after retyping', async () => {
    mockGeocoder()
    const user = userEvent.setup()
    renderWithQuery(<TripForm isPending={false} onSubmit={vi.fn()} />)
    const origin = screen.getByLabelText('Origin')
    await user.type(origin, 'Chic')
    await screen.findByRole('option', { name: 'Chicago, Illinois' }, { timeout: 2000 })
    await user.clear(origin)
    await user.type(origin, 'Denv{Enter}')
    expect(origin).toHaveValue('Denv')
    await screen.findByRole('option', { name: 'Denver, Colorado' }, { timeout: 2000 })
    await user.keyboard('{Enter}')
    expect(origin).toHaveValue('Denver, Colorado')
  })

  it('defaults to 25-mile checkpoints', () => {
    renderWithQuery(<TripForm isPending={false} onSubmit={vi.fn()} />)
    expect(screen.getByRole('button', { name: '25 mi' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows server-side field errors', () => {
    renderWithQuery(<TripForm isPending={false} onSubmit={vi.fn()} serverErrors={{ date: 'Departure time is in the past.' }} />)
    expect(screen.getByText('Departure time is in the past.')).toBeInTheDocument()
  })

  it('shows a loading state while analyzing', () => {
    renderWithQuery(<TripForm isPending onSubmit={vi.fn()} />)
    expect(screen.getByRole('button', { name: /analyzing/i })).toBeDisabled()
  })
})
