// FHE School questions, asked at ZFROG sanctuaries. The first answer in each list is the right one here; the game
// shuffles the answers, and the questions, before showing them.
const BANK = [
  {"q": "What does FHE let a machine do?", "a": ["Compute on data it cannot read", "Read your data faster", "Hide a transaction from the chain"], "why": "Encrypted numbers go in, an encrypted result comes out. The box never opens."},
  {"q": "In what year was the question behind FHE first asked?", "a": ["1978", "1999", "2009"], "why": "Rivest, Adleman and Dertouzos asked if a service could compute on data it cannot see."},
  {"q": "What could Pascal Paillier's 1999 scheme do on encrypted numbers?", "a": ["Add them", "Add and multiply them without limit", "Sort them"], "why": "Half the answer: additions only. He later co-founded Zama."},
  {"q": "Who built the first fully homomorphic scheme, in 2009?", "a": ["Craig Gentry", "Satoshi Nakamoto", "Whitfield Diffie"], "why": "Thirty-one years after the question was first asked."},
  {"q": "Every FHE operation adds something to a ciphertext. What?", "a": ["Noise", "Gas", "A signature"], "why": "Too much noise and the result is lost, so it has to be cleaned up."},
  {"q": "What does bootstrapping do?", "a": ["Refreshes a noisy ciphertext without decrypting it", "Starts a new chain", "Shares the secret key"], "why": "The machine cleans the glass without opening the box."},
  {"q": "How long did one bootstrap take in the first implementation, around 2010?", "a": ["About 30 minutes", "About 30 milliseconds", "About 30 days"], "why": "Thirty minutes for one refresh, at large parameters."},
  {"q": "What did FHEW change in 2014?", "a": ["Refresh time fell to under one second", "It removed noise for good", "It made FHE as fast as plaintext"], "why": "From minutes to a blink."},
  {"q": "Which FHE scheme does Zama build on?", "a": ["TFHE", "RSA", "SHA-256"], "why": "Published in 2016, with bootstrapping under a tenth of a second."},
  {"q": "What is programmable bootstrapping?", "a": ["A refresh that also applies a function through a lookup table", "A way to write contracts without code", "A faster block time"], "why": "Clean the glass and solve the sum in the same breath."},
  {"q": "Roughly how much faster did FHE get in fifteen years?", "a": ["About a million times", "About ten times", "About a hundred times"], "why": "Around six orders of magnitude."},
  {"q": "Compared to plain computation, FHE today is:", "a": ["Much slower, yet fast enough for token transfers", "Exactly as fast", "Faster"], "why": "Slow math. Fast enough for money."},
  {"q": "ZK and FHE are not the same. Which line is right?", "a": ["ZK proves something about a secret, FHE computes on it", "ZK computes, FHE proves", "They are two names for one thing"], "why": "One proves. One computes. Serious systems use both."},
  {"q": "What does Zama attach to every encrypted input?", "a": ["A ZK proof", "A password", "A screenshot"], "why": "The proof shows the input is well formed, without showing it."},
  {"q": "What is the weak point of a TEE, a secure chip?", "a": ["Data is in the clear inside the chip", "It cannot run code", "It needs 13 nodes"], "why": "With FHE the data stays encrypted from end to end."},
  {"q": "What does MPC need that FHE does not?", "a": ["Parties that stay online and do not collude", "A quantum computer", "A new blockchain"], "why": "FHE lets one machine compute alone on ciphertext."},
  {"q": "TFHE's security rests on which kind of problem?", "a": ["Lattice problems", "Factoring large numbers", "Guessing passwords"], "why": "The same family as the post-quantum standards. Believed safe, not proven."},
  {"q": "What is the Zama Protocol?", "a": ["A confidentiality layer on existing chains", "A new layer 1", "A mixer"], "why": "No new swamp. The same swamp, with a hood."},
  {"q": "Where does the heavy FHE computation run?", "a": ["Offchain, on coprocessors that commit results back", "Inside your wallet", "On every validator"], "why": "The chain keeps handles to ciphertexts. Coprocessors do the math."},
  {"q": "Which part of the Zama Protocol handles keys and decryption?", "a": ["The KMS", "The mempool", "The block explorer"], "why": "A threshold network. No single node holds the key."},
  {"q": "How many of the 13 key nodes must agree to decrypt?", "a": ["9", "1", "7"], "why": "A 9 of 13 threshold. No single frog holds the key."},
  {"q": "Where is your input encrypted before it goes onchain?", "a": ["In your browser, on your device", "On the blockchain", "At the KMS"], "why": "Sealed at the start. Your stake in Hood Up is encrypted this way."},
  {"q": "What is public decryption used for?", "a": ["Revealing a result to everyone, like an auction winner", "Showing every balance", "Publishing your private key"], "why": "In Hood Up, the number on a pad is opened this way."},
  {"q": "What does user decryption do?", "a": ["Re-encrypts a result to your own key so only you can read it", "Shows it to all validators", "Deletes the ciphertext"], "why": "The world sees the rules. Only you see your number."},
  {"q": "What is ERC-7984?", "a": ["The confidential token standard", "An NFT royalty standard", "A bridge format"], "why": "Same token. The number stops talking."},
  {"q": "When you shield USDT into cUSDT, what gets encrypted?", "a": ["Balances and transfer amounts", "The token name", "The addresses"], "why": "Addresses stay public. The amounts go dark."},
  {"q": "In a sealed-bid auction on FHE, what stays hidden?", "a": ["Each bid amount", "The auction rules", "The token being sold"], "why": "The clearing price is computed on encrypted bids."},
  {"q": "Why would a company pay salaries in a confidential token?", "a": ["So pay amounts are not public onchain", "To skip gas fees", "To pay faster"], "why": "Your salary is not office lore."},
  {"q": "In confidential vesting, what stays public?", "a": ["Addresses and dates", "The amounts", "Nothing at all"], "why": "Accountable without being exposed."},
  {"q": "FHE for blockchains is often compared to which change on the web?", "a": ["HTTP becoming HTTPS", "Dial-up becoming fibre", "Email becoming chat"], "why": "One day nobody will say confidential. It will just be how it works."},
  {"q": "In Hood Up, what is encrypted while you play?", "a": ["Where the Watchers are", "The shape of the marsh", "Your ladder name"], "why": "Nobody can read the Watcher map, not you and not the team."},
  {"q": "How is the number on a pad worked out?", "a": ["Computed on encrypted data, then only that number is opened", "Read from a hidden server", "Guessed by the browser"], "why": "The contract counts Watchers it cannot see."},
  {"q": "What happens to the marsh when your run ends?", "a": ["It is opened and every number you saw is rechecked", "It is deleted", "It stays secret forever"], "why": "You can verify the game never lied to you."},
  {"q": "Who knows your stake during a run?", "a": ["Only you", "Everyone on the chain", "The ZFROG team"], "why": "It is encrypted in your browser before it leaves."},
];
const shuffle = list => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const KEY = 'hoodup-questions';
/** The next question. Every player gets their own random order, and none comes back until all have been seen. */
export function nextQuestion() {
  let deck = []; try { deck = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { }
  if (!Array.isArray(deck) || !deck.length || deck.some(i => !BANK[i])) deck = shuffle(BANK.map((_, i) => i));
  const item = BANK[deck.shift()]; try { localStorage.setItem(KEY, JSON.stringify(deck)); } catch (e) { }
  const order = shuffle(item.a.map((_, i) => i));
  return { q: item.q, a: order.map(i => item.a[i]), ok: order.indexOf(0), why: item.why };
}
export const QUESTION_COUNT = BANK.length;
