import { useState, useCallback } from 'react'
import { CredentialCard } from './components/CredentialCard'
import { AttestationPanel } from './components/AttestationPanel'
import { LiveDashboard } from './components/LiveDashboard'
import { useCredentials } from './hooks/useCredentials'
import { useContractClient } from './lib/contracts/useContractClient'
import './App.css'

/**
 * Connected wallet address.
 *
 * In a real wallet integration this comes from Freighter / WalletContext.
 * Read from VITE_DEMO_WALLET_ADDRESS for development; null means no wallet.
 */
const CONNECTED_WALLET: string | null =
  (import.meta.env.VITE_DEMO_WALLET_ADDRESS as string | undefined) ?? null

/**
 * Quorum slice ID to use when attesting.
 * Replace with a dynamic slice-selector UI once the slice management page
 * is wired up (tracked as a follow-up to #1462).
 */
const DEFAULT_SLICE_ID = 1n

function App() {
  const { quorumProof } = useContractClient()

  const { credentials, attestorsByCredential, loading, error, refresh } =
    useCredentials(CONNECTED_WALLET)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showAttestation, setShowAttestation] = useState(false)
  const [attestError, setAttestError] = useState<string | null>(null)

  const selectedCredential =
    selectedId != null ? credentials.find((c) => c.id === selectedId) ?? null : null

  const selectedAttestors = selectedId != null
    ? (attestorsByCredential[selectedId] ?? [])
    : []

  /**
   * Real attest handler — submits a signed attestation transaction through the
   * quorumProof contract client.
   *
   * The contract's `attest` function requires (attestor, credentialId, sliceId).
   * The RPC layer in rpc.ts constructs the transaction envelope; signing is
   * handled off-chain by the wallet before submission.
   */
  const handleAttest = useCallback(
    async (credentialId: string) => {
      if (!CONNECTED_WALLET) {
        throw new Error('No wallet connected')
      }
      setAttestError(null)
      try {
        await quorumProof.attest(
          CONNECTED_WALLET,
          BigInt(credentialId),
          DEFAULT_SLICE_ID,
        )
        // Refresh the credential list so the new attestor status is reflected.
        refresh()
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Attestation failed'
        setAttestError(msg)
        throw err // re-throw so AttestationPanel shows its error state
      }
    },
    [quorumProof, refresh],
  )

  return (
    <div className="app">
      <header className="app-header">
        <h1>QuorumProof Dashboard</h1>
        {CONNECTED_WALLET ? (
          <p className="app-header__wallet">
            Wallet: {CONNECTED_WALLET.slice(0, 6)}…{CONNECTED_WALLET.slice(-4)}
          </p>
        ) : (
          <p className="app-header__wallet app-header__wallet--disconnected">
            No wallet connected
          </p>
        )}
      </header>

      <main className="app-main">
        <section className="live-dashboard-section">
          <LiveDashboard />
        </section>

        <section className="credentials-section">
          <div className="credentials-section__header">
            <h2>Your Credentials</h2>
            <button
              className="credentials-section__refresh"
              onClick={refresh}
              disabled={loading}
              aria-label="Refresh credentials"
            >
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>

          {/* Loading state */}
          {loading && (
            <div className="credentials-loading" role="status" aria-live="polite">
              <span className="credentials-loading__spinner" aria-hidden="true" />
              <span>Loading credentials from chain…</span>
            </div>
          )}

          {/* Error state */}
          {error && !loading && (
            <div className="credentials-error" role="alert">
              <strong>Failed to load credentials:</strong> {error}
              <button onClick={refresh} className="credentials-error__retry">
                Retry
              </button>
            </div>
          )}

          {/* Global attest error */}
          {attestError && (
            <div className="credentials-error" role="alert">
              <strong>Attestation error:</strong> {attestError}
            </div>
          )}

          {/* Empty state */}
          {!loading && !error && credentials.length === 0 && (
            <div className="credentials-empty">
              {CONNECTED_WALLET
                ? 'No credentials found for this wallet.'
                : 'Connect a wallet to view your credentials.'}
            </div>
          )}

          {/* Credential grid */}
          {credentials.length > 0 && (
            <>
              {selectedId && (
                <div className="selected-info">
                  <p>Selected Credential ID: {selectedId}</p>
                  <button onClick={() => setSelectedId(null)}>Clear Selection</button>
                </div>
              )}
              <div className="credentials-grid">
                {credentials.map((credential) => (
                  <div key={credential.id}>
                    <CredentialCard
                      credential={credential}
                      onNavigate={(id: string) => {
                        setSelectedId(id)
                        setShowAttestation(true)
                      }}
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {showAttestation && selectedCredential && (
          <section className="attestation-section">
            <button
              className="close-attestation"
              onClick={() => setShowAttestation(false)}
            >
              Close
            </button>
            <AttestationPanel
              credential={selectedCredential}
              attestors={selectedAttestors}
              threshold={{
                signed: selectedAttestors.filter((a) => a.hasSigned).length,
                required: Math.max(selectedAttestors.length, 1),
              }}
              connectedWalletAddress={CONNECTED_WALLET ?? undefined}
              onAttest={handleAttest}
            />
          </section>
        )}

        <section className="info-section">
          <h2>Component Features</h2>
          <ul>
            <li>✓ Credential type icons with color coding</li>
            <li>✓ Truncated credential IDs</li>
            <li>✓ Subject address display</li>
            <li>✓ Issuance date with relative time</li>
            <li>✓ Status badges (Attested/Pending/Revoked)</li>
            <li>✓ Keyboard navigation (Tab, Enter, Space)</li>
            <li>✓ ARIA labels for accessibility</li>
            <li>✓ Revoked credentials with muted styling</li>
            <li>✓ Dark mode support</li>
            <li>✓ Responsive design</li>
            <li>✓ Smooth interactions with reduced-motion support</li>
            <li>✓ Live contract data via Soroban RPC</li>
            <li>✓ Real attestation transactions</li>
          </ul>
        </section>
      </main>
    </div>
  )
}

export default App
