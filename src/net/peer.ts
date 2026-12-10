import { decodeSignal, encodeSignal } from './codes';
import { type IceConfig, iceConfig } from './ice';
import { type NetMsg, parseMsg } from './protocol';

/**
 * A two-player WebRTC data channel set up by exchanging two pasted codes (offer, then answer).
 * Public STUN servers find a direct path through home routers; when firewalls block that, a TURN
 * relay (see ice.ts) carries the traffic instead. There is no game server. The codes contain the
 * players' network addresses: share them only with the person you are playing with.
 */
/** `interrupted`: the network path dropped; WebRTC is trying to recover it (it often does within seconds). */
export type LinkState = 'connecting' | 'open' | 'interrupted' | 'closed';

/** How long an interrupted link may take to come back before it counts as lost, ms. */
export const RECOVER_MS = 15_000;

/** How the two browsers ended up talking: straight to each other, or through a TURN relay. */
export type LinkPath = 'direct' | 'relay' | 'unknown';

/** What the info screen shows about a link. No addresses, ports or credentials. */
export interface LinkDiagnostics {
  connectionState: string;
  iceState: string;
  gatheringState: string;
  channelState: string;
  /** "relay" when ?relay=force limited this side to relayed paths. */
  policy: 'all' | 'relay';
  /** Gathered candidates by type (host, srflx, prflx, relay). */
  localCandidates: Record<string, number>;
  remoteCandidates: Record<string, number>;
  localType?: string;
  remoteType?: string;
  /** udp or tcp between this side and the relay or the other player. */
  protocol?: string;
  /** How this side reaches its TURN relay (udp, tcp, tls), when relayed. */
  relayProtocol?: string;
  rttMs?: number;
  bytesSent?: number;
  bytesReceived?: number;
  path: LinkPath;
}

export class PeerLink {
  onMessage: (m: NetMsg) => void = () => {};
  onState: (s: LinkState) => void = () => {};
  private dc: RTCDataChannel | null = null;
  private recover: ReturnType<typeof setTimeout> | null = null;
  private ended = false;

  private constructor(
    private readonly pc: RTCPeerConnection,
    /** The ICE servers this side offered, and whether a relay was among them. */
    readonly ice: IceConfig,
  ) {
    pc.onconnectionstatechange = () => {
      const c = pc.connectionState;
      if (c === 'failed' || c === 'closed') return this.lost();
      if (c === 'disconnected') {
        // Often a brief blip (Wi-Fi roaming, a relay hiccup): give it time to come back by itself.
        if (this.recover === null && this.open) {
          this.onState('interrupted');
          this.recover = setTimeout(() => this.lost(), RECOVER_MS);
        }
      } else if (c === 'connected' && this.recover !== null) {
        clearTimeout(this.recover);
        this.recover = null;
        this.onState('open');
      }
    };
  }

  static supported(): boolean {
    return typeof RTCPeerConnection !== 'undefined' && typeof CompressionStream !== 'undefined';
  }

  /** Host side: create the link and the invite code to send to the other player. */
  static async host(ice?: IceConfig): Promise<{ link: PeerLink; invite: string }> {
    const cfg = ice ?? (await iceConfig());
    const link = new PeerLink(new RTCPeerConnection({ iceServers: cfg.servers, iceTransportPolicy: cfg.forceRelay ? 'relay' : 'all' }), cfg);
    link.attach(link.pc.createDataChannel('atc', { ordered: true }));
    await link.pc.setLocalDescription(await link.pc.createOffer());
    await gathered(link.pc);
    return { link, invite: await encodeSignal({ v: 1, kind: 'offer', sdp: link.pc.localDescription!.sdp }) };
  }

  /** Host side: finish with the reply code the other player sent back. */
  async accept(reply: string): Promise<void> {
    const blob = await decodeSignal(reply);
    if (blob.kind !== 'answer') throw new Error('That is an invite code. Paste the reply code your partner sent you.');
    await this.pc.setRemoteDescription({ type: 'answer', sdp: blob.sdp });
  }

  /** Guest side: take an invite code and produce the reply code to send back. */
  static async join(invite: string, ice?: IceConfig): Promise<{ link: PeerLink; reply: string }> {
    const blob = await decodeSignal(invite);
    if (blob.kind !== 'offer') throw new Error('That is a reply code. Paste the invite code from the host.');
    const cfg = ice ?? (await iceConfig());
    const link = new PeerLink(new RTCPeerConnection({ iceServers: cfg.servers, iceTransportPolicy: cfg.forceRelay ? 'relay' : 'all' }), cfg);
    link.pc.ondatachannel = (e) => link.attach(e.channel);
    await link.pc.setRemoteDescription({ type: 'offer', sdp: blob.sdp });
    await link.pc.setLocalDescription(await link.pc.createAnswer());
    await gathered(link.pc);
    return { link, reply: await encodeSignal({ v: 1, kind: 'answer', sdp: link.pc.localDescription!.sdp }) };
  }

  /** Whether the connected link goes through a relay (either side's). */
  async path(): Promise<LinkPath> {
    return (await this.diagnostics()).path;
  }

  /**
   * Connection details for the info screen: states, candidate types, protocol and round-trip time.
   * Never addresses or credentials: candidate types and counts only.
   */
  async diagnostics(): Promise<LinkDiagnostics> {
    const out: LinkDiagnostics = {
      connectionState: this.pc.connectionState,
      iceState: this.pc.iceConnectionState,
      gatheringState: this.pc.iceGatheringState,
      channelState: this.dc?.readyState ?? 'none',
      policy: this.ice.forceRelay ? 'relay' : 'all',
      localCandidates: {},
      remoteCandidates: {},
      path: 'unknown',
    };
    try {
      const stats = await this.pc.getStats();
      let pairId: string | undefined;
      stats.forEach((r) => {
        if (r.type === 'transport' && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId;
        if (r.type === 'local-candidate' || r.type === 'remote-candidate') {
          const bucket = r.type === 'local-candidate' ? out.localCandidates : out.remoteCandidates;
          const t = String(r.candidateType ?? 'unknown');
          bucket[t] = (bucket[t] ?? 0) + 1;
        }
      });
      let pair: RTCIceCandidatePairStats | undefined;
      stats.forEach((r) => {
        if (r.type === 'candidate-pair' && (r.id === pairId || (!pairId && r.nominated && r.state === 'succeeded'))) pair = r;
      });
      if (pair) {
        const local = stats.get(pair.localCandidateId);
        const remote = stats.get(pair.remoteCandidateId);
        out.localType = local?.candidateType;
        out.remoteType = remote?.candidateType;
        out.protocol = local?.protocol;
        out.relayProtocol = local?.relayProtocol;
        if (typeof pair.currentRoundTripTime === 'number') out.rttMs = Math.round(pair.currentRoundTripTime * 1000);
        out.bytesSent = pair.bytesSent;
        out.bytesReceived = pair.bytesReceived;
        const types = [out.localType, out.remoteType];
        out.path = types.includes('relay') ? 'relay' : types.some(Boolean) ? 'direct' : 'unknown';
      }
    } catch {
      /* stats unavailable: keep the states */
    }
    return out;
  }

  get open(): boolean {
    return this.dc?.readyState === 'open';
  }

  /** Bytes queued on the channel and not yet sent: a growing backlog means the link is slower than we send. */
  get buffered(): number {
    return this.dc?.bufferedAmount ?? 0;
  }

  send(m: NetMsg): void {
    if (this.dc?.readyState === 'open') this.dc.send(JSON.stringify(m));
  }

  close(): void {
    this.ended = true;
    if (this.recover !== null) clearTimeout(this.recover);
    this.dc?.close();
    this.pc.close();
  }

  /** The link is gone for good: report it once. */
  private lost(): void {
    if (this.recover !== null) clearTimeout(this.recover);
    this.recover = null;
    if (this.ended) return;
    this.ended = true;
    this.onState('closed');
  }

  private attach(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => this.onState('open');
    dc.onclose = () => this.lost();
    dc.onmessage = (e) => {
      const m = parseMsg(e.data);
      if (m) this.onMessage(m);
    };
  }
}

/** Wait until ICE candidates are gathered (so one code carries everything), or 5 s. A TURN
 * allocation normally takes well under a second, so relay candidates make it into the code. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    pc.addEventListener('icegatheringstatechange', check);
    setTimeout(done, 5000);
  });
}
