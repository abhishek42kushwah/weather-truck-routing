import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TripAnalysis } from '../../api/types'
import { analysis, route } from '../../test/fixtures'
import { jsonResponse, renderWithQuery } from '../../test/render'
import { RouteSafeAssistant } from './RouteSafeAssistant'

afterEach(() => vi.restoreAllMocks())

const trip = analysis({ routes: [route(), route({ id: 'B' }), route({ id: 'C' })] })
const reply = (text: string, conversation = 'token-1', expired = false) =>
  jsonResponse({
    data: {
      reply: text,
      conversation,
      conversation_expired: expired,
      trip_id: trip.id,
      trip_context_used: true,
      provider: 'gemini',
    },
  })
const failure = (code: string, status: number) => jsonResponse({ error: { code, message: `failed: ${code}`, details: {} } }, status)

/** Mocks the API. `answers` are used in order for chat requests; returns the chat bodies sent. */
function mockApi(answers: (() => Response | Promise<Response>)[], available = true) {
  const sent: Record<string, unknown>[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (!String(input).endsWith('/chat/')) return jsonResponse({ data: { available, max_message_length: 50 } })
    sent.push(JSON.parse(String(init?.body)))
    return answers[sent.length - 1]!()
  })
  return sent
}

async function openChat(current: TripAnalysis | undefined = trip) {
  const user = userEvent.setup()
  const view = renderWithQuery(<RouteSafeAssistant analysis={current} routeId="B" />)
  await user.click(screen.getByRole('button', { name: /open routesafe assistant/i }))
  await screen.findByRole('dialog', { name: 'RouteSafe Assistant' })
  const show = (next: TripAnalysis | undefined) =>
    view.rerender(
      <QueryClientProvider client={view.client}>
        <RouteSafeAssistant analysis={next} routeId="A" />
      </QueryClientProvider>,
    )
  return { user, show }
}

const input = () => screen.getByLabelText('Message')

describe('RouteSafe Assistant', () => {
  it('opens with a greeting, closes with Escape and returns focus', async () => {
    mockApi([])
    const { user } = await openChat()
    expect(screen.getByText(/Hello! I'm RouteSafe Assistant/)).toBeInTheDocument()
    expect(input()).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /open routesafe assistant/i })).toHaveFocus()
  })

  it('sends a suggested question about the open trip and renders the Markdown reply', async () => {
    const sent = mockApi([() => reply('**Route A** has:\n\n- 0 Severe miles')])
    const { user } = await openChat()
    expect(screen.getByRole('button', { name: 'Compare all three routes.' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Which route is safest?' }))
    expect((await screen.findByText('Route A')).tagName).toBe('STRONG')
    expect(within(screen.getByRole('log')).getByRole('listitem')).toHaveTextContent('0 Severe miles')
    expect(sent[0]).toEqual({ message: 'Which route is safest?', trip_id: trip.id, route_id: 'B', conversation: '' })
  })

  it('never renders links, images or raw HTML from a reply', async () => {
    mockApi([() => reply('[click](https://evil.test) ![x](https://evil.test/p.png) <img src=x onerror=alert(1)> done')])
    const { user } = await openChat()
    await user.type(input(), 'hi{Enter}')
    await screen.findByText(/done/)
    const log = screen.getByRole('log')
    expect(log.querySelector('a, img, script')).toBeNull()
  })

  it('shows a typing indicator and blocks duplicate submissions', async () => {
    let finish: (r: Response) => void = () => {}
    const sent = mockApi([() => new Promise((resolve) => (finish = resolve))])
    const { user } = await openChat()
    await user.type(input(), 'first{Enter}')
    expect(screen.getByText(/is typing/)).toBeInTheDocument()
    await user.type(input(), 'second{Enter}')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(sent).toHaveLength(1)
    expect(input()).toHaveValue('second') // kept, not lost
    await act(async () => finish(reply('Answer')))
    expect(await screen.findByText('Answer')).toBeInTheDocument()
    expect(screen.queryByText(/is typing/)).not.toBeInTheDocument()
  })

  it('carries the conversation into follow-ups and keeps it when closed and reopened', async () => {
    const sent = mockApi([() => reply('First answer', 'token-1'), () => reply('Second answer', 'token-2')])
    const { user } = await openChat()
    await user.type(input(), 'Why Route B?{Enter}')
    await screen.findByText('First answer')
    await user.click(screen.getByRole('button', { name: 'Close assistant' }))
    await user.click(screen.getByRole('button', { name: /open routesafe assistant/i }))
    expect(screen.getByText('First answer')).toBeInTheDocument()
    await user.type(input(), 'What about its wind?{Enter}')
    await screen.findByText('Second answer')
    expect(sent[1]).toMatchObject({ conversation: 'token-1', trip_id: trip.id })
  })

  it('retries a failed question without repeating it in the transcript', async () => {
    const sent = mockApi([() => failure('assistant_timeout', 504), () => reply('Recovered')])
    const { user } = await openChat()
    await user.type(input(), 'Explain the wind{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('failed: assistant_timeout')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Recovered')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getAllByText('Explain the wind')).toHaveLength(1)
    expect(sent[1]).toEqual(sent[0])
  })

  it('offers no retry when repeating the question cannot help', async () => {
    mockApi([() => failure('assistant_refused', 422)])
    const { user } = await openChat()
    await user.type(input(), 'x{Enter}')
    await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('says so when no AI provider is configured', async () => {
    const sent = mockApi([], false)
    await openChat()
    expect(await screen.findByText(/no AI provider is configured/)).toBeInTheDocument()
    expect(input()).toBeDisabled()
    expect(screen.queryByRole('list', { name: 'Suggested questions' })).not.toBeInTheDocument()
    expect(sent).toHaveLength(0)
  })

  it('says when earlier messages have expired', async () => {
    mockApi([() => reply('Fresh answer', 'token-2', true)])
    const { user } = await openChat()
    await user.type(input(), 'And the wind?{Enter}')
    await screen.findByText('Fresh answer')
    expect(screen.getByText(/Earlier messages expired/)).toBeInTheDocument()
  })

  it("uses the server's message length limit", async () => {
    mockApi([])
    await openChat()
    await waitFor(() => expect(input()).toHaveAttribute('maxlength', '50'))
  })

  it('clears the conversation', async () => {
    const sent = mockApi([() => reply('Old answer'), () => reply('New answer')])
    const { user } = await openChat()
    await user.type(input(), 'one{Enter}')
    await screen.findByText('Old answer')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByText('Old answer')).not.toBeInTheDocument()
    await user.type(input(), 'two{Enter}')
    await screen.findByText('New answer')
    expect(sent[1]).toMatchObject({ conversation: '' })
  })

  it('drops the old context and any late answer when the trip changes', async () => {
    let finish: (r: Response) => void = () => {}
    const sent = mockApi([() => new Promise((resolve) => (finish = resolve)), () => reply('About the new trip')])
    const { user, show } = await openChat()
    await user.type(input(), 'Which route?{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    const other = { ...trip, id: '7b0c0d1e-1111-4a5b-9c9d-bbbbbbbbbbbb' }
    show(other)
    expect(screen.getByText('Now discussing: Chicago → Denver')).toBeInTheDocument()
    await act(async () => finish(reply('About the old trip')))
    expect(screen.queryByText('About the old trip')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('About the new trip')
    expect(sent[1]).toMatchObject({ trip_id: other.id, conversation: '' })
  })

  it('offers app help instead of trip questions when no trip is open', async () => {
    const sent = mockApi([() => reply('Pick an origin…')])
    const user = userEvent.setup()
    renderWithQuery(<RouteSafeAssistant analysis={undefined} routeId={null} />)
    await user.click(screen.getByRole('button', { name: /open routesafe assistant/i }))
    await user.click(await screen.findByRole('button', { name: 'How do I generate a trip?' }))
    await screen.findByText('Pick an origin…')
    expect(sent[0]).toMatchObject({ trip_id: null, route_id: '' })
  })
})
