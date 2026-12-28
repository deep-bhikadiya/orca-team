import type { RpcRequest } from '../core'
import type { DeviceEntry } from './pairing/device-entry'
import type { Bot } from '../../../../shared/bot-types'
import {
  denyOtherServer,
  denyTeamPhone,
  maySeeSharedAgents,
  staysOnTeamServer
} from '../../../team/authz/team-phone-gate'
import { teamRefusalCode } from '../../../team/authz/team-rpc-gate'
import type { BotShareDevice, BotShareDeviceStore } from './pairing/bot-share-device-store'
import { botShareCallerScopeOf, callerScopeOf } from './pairing/device-principal'
import { settleRemovedPairedClient } from '../../orchestration/federation/client-asks/client-ask-queue'
import { RuntimeRpcMobileDevices } from './runtime-rpc-mobile-devices'

// A shared agent's teammate devices: their own store, ended with the phones provisioned under them.
export class RuntimeRpcBotShareDevices extends RuntimeRpcMobileDevices {
  /** Answers a phone that may not call here: one whose pass ended, or a team member's. */
  protected refusesPhone(
    device: DeviceEntry,
    { id, method }: RpcRequest,
    reply: (response: string) => void
  ): boolean {
    if (this.accountPhones.refuses(device.accountPhone, method)) {
      reply(JSON.stringify(this.buildError(id, 'phone_pass_required', 'No pass')))
      return true
    }
    const refusal = device.scope === 'mobile' ? denyTeamPhone(device) : null
    if (refusal) {
      reply(JSON.stringify(this.buildError(id, teamRefusalCode(refusal), refusal)))
    }
    return refusal !== null
  }

  /** Whether a phone's calls may go on to the servers this one is paired with. */
  protected relaysForPhone(device: DeviceEntry): boolean {
    return device.scope === 'mobile' && !staysOnTeamServer(device)
  }

  /** Answers a call for another server by a team member's phone, which would run here instead. */
  protected refusesOtherServer(
    device: DeviceEntry,
    { id, executionHost }: RpcRequest,
    reply: (response: string) => void
  ): boolean {
    const refusal =
      device.scope === 'mobile' && staysOnTeamServer(device) ? denyOtherServer(executionHost) : null
    if (refusal) {
      reply(JSON.stringify(this.buildError(id, 'forbidden', refusal)))
    }
    return refusal !== null
  }

  /** The agents whose people's workspaces a paired computer may open: none for a team member's. */
  protected sharedAgentsFor(device: DeviceEntry): Bot[] {
    return maySeeSharedAgents(device) ? this.runtime.bots.list() : []
  }

  /** Ends a shared bot's teammate devices (one teammate's with `accountId`), each with the phones
   *  provisioned under it: Relay credential queued for revoke, row removed, sockets closed now. */
  async revokeBotShareDevices(botId: string, accountId?: string): Promise<boolean> {
    const store = this.botShareDevices
    const ended = store
      ? await this.endBotShareDevices(
          store,
          store
            .list()
            .filter(
              (device) =>
                device.botId === botId &&
                (accountId === undefined || device.accountId === accountId)
            )
        )
      : false
    return ended
  }

  /** Ends the phone `deviceId` its teammate's computer `parentDeviceId` asked for, and no other. */
  async revokeBotSharePhone(parentDeviceId: string, deviceId: string): Promise<boolean> {
    const store = this.botShareDevices
    const phone = store?.get(deviceId)
    return store && phone?.parentDeviceId === parentDeviceId
      ? await this.endBotShareDevices(store, [phone])
      : false
  }

  private async endBotShareDevices(
    store: BotShareDeviceStore,
    roots: readonly BotShareDevice[]
  ): Promise<boolean> {
    const plan = store.withChildren(roots)
    try {
      for (const device of plan) {
        // Keep the row until its Relay cleanup is durable, so a retry finds it again.
        if (device.relayBinding && !this.queueRelayDeviceRevoke(device.relayBinding)) {
          return false
        }
        if (!(await this.queuePhoneCredentialRemoval(device))) {
          return false
        }
        await store.remove(device.deviceId)
        this.runtime.forgetClientNavigationState(device.deviceId)
        if (device.scope === 'runtime') {
          // As a removed paired computer, but its askers are told nothing new.
          settleRemovedPairedClient(this.runtime, { deviceId: device.deviceId, name: null })
        }
      }
      return true
    } finally {
      // A row kept for a retry still loses its live sockets now.
      for (const device of plan) {
        this.mobileSocketWiring?.terminateDeviceConnections(device.deviceId)
      }
      if (plan.length > 0) {
        this.mobileRelayPairingProvider?.onDemandStateChanged?.()
      }
    }
  }

  /** See `BotShareDevices.isOwnerDevice`. Share devices live in their own store, never this registry. */
  isOwnerDevice(deviceId: string): boolean {
    const device = this.deviceRegistry?.getDevice(deviceId)
    return device ? callerScopeOf(device).kind !== 'bot-share' : false
  }

  /** See `BotShareDevices.teammateOfDevice`: the scope admission stamps, read for a device id. */
  teammateOfDevice(deviceId: string): { botId: string; accountId: string } | null {
    const share = this.botShareDevices?.get(deviceId)
    const device = share ? null : this.deviceRegistry?.getDevice(deviceId)
    const scope = share ? botShareCallerScopeOf(share, undefined) : device && callerScopeOf(device)
    return scope?.kind === 'bot-share' ? { botId: scope.botId, accountId: scope.accountId } : null
  }

  /** A phone's share credential leaves Orca Cloud too, retried from its outbox until it does. */
  private async queuePhoneCredentialRemoval(device: BotShareDevice): Promise<boolean> {
    if (!device.shareId) {
      return true
    }
    try {
      await this.phoneCredentialOutbox.remove({
        botId: device.botId,
        shareId: device.shareId,
        deviceId: device.deviceId
      })
      return true
    } catch (error) {
      console.error('[runtime] Failed to persist a phone share credential removal:', error)
      return false
    }
  }
}
