/**
 * useCredentials — React hook that fetches credential and attestor data for a
 * given wallet address from the live Soroban contract clients.
 *
 * Data flow:
 *   sbtRegistry.getTokensByOwner(walletAddress)
 *     → for each token: sbtRegistry.getToken(tokenId)
 *     → for each token.credential_id: quorumProof.getCredential(credentialId)
 *     → for each credential: quorumProof.getAttestors(credentialId)
 *
 * The on-chain Credential.credential_type (u32) is mapped to the dashboard's
 * CredentialType string using the same CREDENTIAL_TYPE_MAP defined in
 * types/credential.ts comments.  Unknown type codes fall back to 'certification'
 * so the UI never crashes on a future type added to the contract before the
 * dashboard is updated.
 */

import { useState, useEffect, useCallback } from 'react'
import { useContractClient } from '../lib/contracts/useContractClient'
import type { Credential as DashboardCredential, CredentialType } from '../types/credential'
import type { Attestor } from '../types/attestor'

// Mapping of on-chain credential_type u32 values to dashboard CredentialType strings.
// These values are assigned at deployment time; see contracts/quorum_proof/src/lib.rs.
// 0 is reserved / invalid (the contract rejects it).
const CREDENTIAL_TYPE_MAP: Record<number, CredentialType> = {
  1: 'degree',
  2: 'license',
  3: 'employment',
  4: 'certification',
  5: 'research',
}

function mapCredentialType(typeId: number): CredentialType {
  return CREDENTIAL_TYPE_MAP[typeId] ?? 'certification'
}

export interface UseCredentialsResult {
  credentials: DashboardCredential[]
  attestorsByCredential: Record<string, Attestor[]>
  loading: boolean
  error: string | null
  /** Re-fetch all data from the contracts. */
  refresh: () => void
}

export function useCredentials(walletAddress: string | null): UseCredentialsResult {
  const { quorumProof, sbtRegistry } = useContractClient()

  const [credentials, setCredentials] = useState<DashboardCredential[]>([])
  const [attestorsByCredential, setAttestorsByCredential] = useState<Record<string, Attestor[]>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fetchKey, setFetchKey] = useState(0)

  const refresh = useCallback(() => {
    setFetchKey((k) => k + 1)
  }, [])

  useEffect(() => {
    if (!walletAddress) {
      setCredentials([])
      setAttestorsByCredential({})
      return
    }

    let cancelled = false

    async function fetchAll() {
      setLoading(true)
      setError(null)

      try {
        // 1. All SBT token IDs owned by this wallet.
        const tokenIds = await sbtRegistry.getTokensByOwner(walletAddress!)

        // 2. Resolve each token to its on-chain credential.
        const dashboardCredentials: DashboardCredential[] = []
        const attestorsMap: Record<string, Attestor[]> = {}

        await Promise.all(
          tokenIds.map(async (tokenId) => {
            const token = await sbtRegistry.getToken(tokenId)
            if (!token) return

            const cred = await quorumProof.getCredential(token.credential_id)
            if (!cred) return

            const credentialIdStr = token.credential_id.toString()

            // 3. Map on-chain Credential → dashboard Credential.
            const dashCred: DashboardCredential = {
              id: credentialIdStr,
              type: mapCredentialType(cred.credential_type),
              // title falls back to the metadata URI until the credential
              // metadata resolver (issue #1xxx) is wired up.
              title: token.metadata_uri || `Credential #${credentialIdStr}`,
              subjectAddress: cred.subject,
              issuanceDate: new Date(), // on-chain issuance timestamp not in current struct; placeholder
              status: cred.revoked
                ? 'revoked'
                : cred.suspended
                ? 'pending'
                : 'attested',
              issuer: {
                name: cred.issuer,
              },
              expirationDate: cred.expires_at != null
                ? new Date(Number(cred.expires_at) * 1000)
                : undefined,
            }

            dashboardCredentials.push(dashCred)

            // 4. Attestor list for this credential.
            const attestorAddresses = await quorumProof.getAttestors(token.credential_id)
            attestorsMap[credentialIdStr] = attestorAddresses.map((addr) => ({
              address: addr,
              hasSigned: true,
            }))
          })
        )

        if (!cancelled) {
          setCredentials(dashboardCredentials)
          setAttestorsByCredential(attestorsMap)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load credentials')
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    fetchAll()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, fetchKey])

  return { credentials, attestorsByCredential, loading, error, refresh }
}
