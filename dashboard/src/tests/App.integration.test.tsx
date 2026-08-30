/**
 * Integration test: fetch → render → attest flow for the dashboard.
 *
 * The RPC layer (`dashboard/src/lib/contracts/rpc.ts`) is mocked at the
 * module boundary so no real Soroban node is required.  Everything above
 * the RPC layer — useCredentials, App, CredentialCard, AttestationPanel —
 * runs against the real implementation.
 *
 * Scenarios covered:
 * 1. Loading state is shown while the RPC calls are in-flight.
 * 2. Credentials fetched from the contracts are rendered as CredentialCards.
 * 3. Clicking a card opens the AttestationPanel for that credential.
 * 4. Submitting an attestation calls quorumProof.attest with the correct args.
 * 5. Error state is shown when the RPC layer throws.
 * 6. Empty state is shown when no tokens exist for the wallet.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import App from '../../App'

// ── RPC mock ─────────────────────────────────────────────────────────────────
// Mock the entire rpc module so no real fetch() calls go out.

const mockInvokeContract = vi.fn()
vi.mock('../../lib/contracts/rpc', () => ({
  invokeContract: mockInvokeContract,
}))

// ── Fixtures ─────────────────────────────────────────────────────────────────

const WALLET = 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGPCZGZZWBQ2CHZ59TYI4P'
const TOKEN_ID = 1n
const CREDENTIAL_ID = 42n
const SLICE_ID = 1n

const mockToken = {
  id: TOKEN_ID,
  owner: WALLET,
  credential_id: CREDENTIAL_ID,
  metadata_uri: 'Bachelor of Science in Computer Science',
}

const mockCredential = {
  id: CREDENTIAL_ID,
  subject: WALLET,
  issuer: 'MIT',
  credential_type: 1, // degree
  metadata_hash: 'abc123',
  revoked: false,
  suspended: false,
  expires_at: null,
}

// ── Helper: inject env var ────────────────────────────────────────────────────
// App.tsx reads VITE_DEMO_WALLET_ADDRESS via import.meta.env.
// We patch it on the import.meta.env object for the duration of tests.

function setWallet(addr: string | undefined) {
  // @ts-expect-error patching Vite's import.meta.env for tests
  import.meta.env.VITE_DEMO_WALLET_ADDRESS = addr
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe('Dashboard integration: fetch → render → attest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setWallet(WALLET)

    // Default mock sequence for a successful fetch:
    //   1. getTokensByOwner  → [TOKEN_ID]
    //   2. getToken          → mockToken
    //   3. getCredential     → mockCredential
    //   4. getAttestors      → []
    mockInvokeContract
      .mockImplementationOnce(({ method }: { method: string }) => {
        if (method === 'get_tokens_by_owner') return Promise.resolve([TOKEN_ID])
      })
      .mockImplementationOnce(({ method }: { method: string }) => {
        if (method === 'get_token') return Promise.resolve(mockToken)
      })
      .mockImplementationOnce(({ method }: { method: string }) => {
        if (method === 'get_credential') return Promise.resolve(mockCredential)
      })
      .mockImplementationOnce(({ method }: { method: string }) => {
        if (method === 'get_attestors') return Promise.resolve([])
      })
  })

  // ── 1. Loading state ───────────────────────────────────────────────────────
  it('shows a loading indicator while the RPC calls are in-flight', () => {
    // Never resolve — keeps the component in loading state.
    mockInvokeContract.mockReset()
    mockInvokeContract.mockReturnValue(new Promise(() => {}))

    render(<App />)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText(/loading credentials from chain/i)).toBeInTheDocument()
  })

  // ── 2. Credential card renders ─────────────────────────────────────────────
  it('renders a CredentialCard for each fetched credential', async () => {
    render(<App />)

    await waitFor(() => {
      expect(
        screen.getByText('Bachelor of Science in Computer Science'),
      ).toBeInTheDocument()
    })

    // Card should not show a loading indicator anymore.
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  // ── 3. AttestationPanel opens on card click ────────────────────────────────
  it('opens the AttestationPanel when a CredentialCard is clicked', async () => {
    render(<App />)

    await waitFor(() => {
      expect(
        screen.getByText('Bachelor of Science in Computer Science'),
      ).toBeInTheDocument()
    })

    const card = screen
      .getByText('Bachelor of Science in Computer Science')
      .closest('[role="button"]')
    expect(card).not.toBeNull()
    fireEvent.click(card!)

    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: /credential attestation panel/i }),
      ).toBeInTheDocument()
    })
  })

  // ── 4. Attest handler calls quorumProof.attest ─────────────────────────────
  it('calls quorumProof.attest with correct args when the attest button is clicked', async () => {
    // Mock the attest call to resolve successfully.
    mockInvokeContract.mockImplementation(({ method }: { method: string }) => {
      if (method === 'attest') return Promise.resolve(undefined)
      // For the refresh cycle after attestation:
      if (method === 'get_tokens_by_owner') return Promise.resolve([TOKEN_ID])
      if (method === 'get_token') return Promise.resolve(mockToken)
      if (method === 'get_credential') return Promise.resolve(mockCredential)
      if (method === 'get_attestors') return Promise.resolve([WALLET])
      return Promise.resolve(null)
    })

    // The connected wallet must be in the attestors list for the button to appear.
    // Re-set up default mocks with wallet as an attestor.
    mockInvokeContract.mockReset()
    mockInvokeContract.mockImplementation(({ method }: { method: string }) => {
      if (method === 'get_tokens_by_owner') return Promise.resolve([TOKEN_ID])
      if (method === 'get_token') return Promise.resolve(mockToken)
      if (method === 'get_credential') return Promise.resolve(mockCredential)
      if (method === 'get_attestors') return Promise.resolve([WALLET])
      if (method === 'attest') return Promise.resolve(undefined)
      return Promise.resolve(null)
    })

    render(<App />)

    await waitFor(() => {
      expect(
        screen.getByText('Bachelor of Science in Computer Science'),
      ).toBeInTheDocument()
    })

    // Open attestation panel.
    const card = screen
      .getByText('Bachelor of Science in Computer Science')
      .closest('[role="button"]')!
    fireEvent.click(card)

    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: /credential attestation panel/i }),
      ).toBeInTheDocument()
    })

    // Click the attest button.
    const attestButton = screen.getByRole('button', {
      name: /submit attestation/i,
    })
    fireEvent.click(attestButton)

    await waitFor(() => {
      // Verify the contract client was called with the correct parameters.
      const attestCall = mockInvokeContract.mock.calls.find(
        ([params]: [{ method: string }]) => params.method === 'attest',
      )
      expect(attestCall).toBeDefined()
      const [params] = attestCall!
      expect(params.args).toEqual([WALLET, CREDENTIAL_ID, SLICE_ID])
    })
  })

  // ── 5. Error state ─────────────────────────────────────────────────────────
  it('shows an error message when the RPC call fails', async () => {
    mockInvokeContract.mockReset()
    mockInvokeContract.mockRejectedValue(new Error('RPC connection refused'))

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.getByText(/failed to load credentials/i)).toBeInTheDocument()
      expect(screen.getByText(/rpc connection refused/i)).toBeInTheDocument()
    })
  })

  // ── 6. Empty state (no tokens) ─────────────────────────────────────────────
  it('shows an empty-state message when the wallet has no credentials', async () => {
    mockInvokeContract.mockReset()
    mockInvokeContract.mockResolvedValue([]) // getTokensByOwner returns empty array

    render(<App />)

    await waitFor(() => {
      expect(
        screen.getByText(/no credentials found for this wallet/i),
      ).toBeInTheDocument()
    })
  })
})
