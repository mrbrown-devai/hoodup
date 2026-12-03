export const QUESTIONS = [
  { q: 'What does FHE let a machine do?', a: ['Read your data faster', 'Compute on data it cannot read', 'Hide a transaction from the chain'], ok: 1, why: 'Encrypted numbers go in, an encrypted result comes out. The box never opens.' },
  { q: 'Every FHE operation adds something to a ciphertext. What?', a: ['Noise', 'Gas', 'A signature'], ok: 0, why: 'Too much noise and the result is lost, so it has to be cleaned up.' },
  { q: 'What does bootstrapping do?', a: ['Starts a new chain', 'Refreshes a noisy ciphertext without decrypting it', 'Shares the secret key'], ok: 1, why: 'The machine cleans the glass without opening the box.' },
  { q: 'Who built the first fully homomorphic scheme, in 2009?', a: ['Craig Gentry', 'Satoshi Nakamoto', 'Whitfield Diffie'], ok: 0, why: 'Thirty-one years after the question was first asked in 1978.' },
  { q: 'ZK and FHE are not the same. Which line is right?', a: ['ZK computes, FHE proves', 'ZK proves something about a secret, FHE computes on it', 'They are two names for one thing'], ok: 1, why: 'One proves. One computes. Serious systems use both.' },
  { q: 'What is the Zama Protocol?', a: ['A new layer 1', 'A confidentiality layer on existing chains', 'A mixer'], ok: 1, why: 'No new swamp. The same swamp, with a hood.' },
  { q: 'How many of the 13 key nodes must agree to decrypt?', a: ['1', '7', '9'], ok: 2, why: 'A 9 of 13 threshold. No single frog holds the key.' },
  { q: 'What is ERC-7984?', a: ['The confidential token standard', 'An NFT royalty standard', 'A bridge format'], ok: 0, why: 'Same token. The number stops talking.' },
];
