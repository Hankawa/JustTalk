// A passkey holds the key to one's kept account (net/keep.ts): its PRF output, the same every time for the same passkey, seals the data key. Nothing
// is verified by a server and no assertion leaves the browser; the passkey is only a secret that the person's password manager keeps and syncs.
// Offered only where it really works: a browser that says it has PRF, on https or localhost. Electron's own window claims PRF too, but refuses
// every call from its file:// page (tested 2026-12-20, Electron 45 on Windows 11), so the desktop program never offers it.
import { fromB64, toB64 } from '../net/pictures.ts';

const SALT = new TextEncoder().encode('jt-keep-prf-1');
const rp = () => location.hostname;
const random = () => crypto.getRandomValues(new Uint8Array(32));
const b64url = (b: ArrayBuffer) => toB64(new Uint8Array(b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function canPasskey(): Promise<boolean> {
  if (!window.isSecureContext || (!/^https:$/.test(location.protocol) && rp() !== 'localhost')) return false;
  const P = window.PublicKeyCredential as any;
  if (!P?.getClientCapabilities) return false;
  try {
    const c = await P.getClientCapabilities();
    return !!c['extension:prf'] && !!(c.passkeyPlatformAuthenticator || c.hybridTransport);
  } catch {
    return false;
  }
}
/** A new passkey for the box `id`. Its PRF output, or nothing when this passkey cannot give one (then it is forgotten again). */
export async function makePasskey(id: string, name: string): Promise<{ prf: Uint8Array; c: string } | undefined> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'JustChat', id: rp() },
      user: { id: new TextEncoder().encode(id), name: `JustChat · ${name}`, displayName: name },
      challenge: random(),
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      extensions: { prf: { eval: { first: SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) return undefined;
  const x = cred.getClientExtensionResults() as any,
    c = toB64(new Uint8Array(cred.rawId));
  if (!x.prf?.enabled) {
    void forgetPasskey(c);
    return undefined;
  }
  // some authenticators give the output only when the passkey is used: once more, for this one only
  const first: ArrayBuffer | undefined = x.prf.results?.first ?? (await usePasskey(cred.rawId))?.prf.buffer;
  return first ? { prf: new Uint8Array(first), c } : undefined;
}
/** Somebody signs in with a passkey: which box, and its PRF output. */
export async function usePasskey(only?: ArrayBuffer): Promise<{ id: string; prf: Uint8Array } | undefined> {
  const a = (await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      rpId: rp(),
      userVerification: 'required',
      ...(only ? { allowCredentials: [{ type: 'public-key', id: only }] } : {}),
      extensions: { prf: { eval: { first: SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const r = a?.response as AuthenticatorAssertionResponse | undefined,
    first = (a?.getClientExtensionResults() as any)?.prf?.results?.first as ArrayBuffer | undefined;
  if (!r?.userHandle || !first) return undefined;
  return { id: new TextDecoder().decode(r.userHandle), prf: new Uint8Array(first) };
}
/** The box is gone: the password manager may drop the passkey too, where the browser can say so. */
export async function forgetPasskey(c: string) {
  try {
    await (PublicKeyCredential as any).signalUnknownCredential?.({
      rpId: rp(),
      credentialId: b64url(fromB64(c).buffer),
    });
  } catch {
    /* only a hint */
  }
}
