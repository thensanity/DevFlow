declare module 'libsodium-wrappers' {
  const ready: Promise<void>
  function crypto_box_seal(message: Uint8Array, publicKey: Uint8Array): Uint8Array

  export { ready, crypto_box_seal }
}
