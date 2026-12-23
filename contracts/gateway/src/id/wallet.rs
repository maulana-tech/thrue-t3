//! Proof that a wallet belongs to an account: the wallet's `personal_sign` (EIP-191) of a message naming the account.

use k256::ecdsa::{RecoveryId, Signature, VerifyingKey};
use sha3::{Digest, Keccak256};

/// What the wallet signs. It names the account, so a signature for one account cannot be used for another.
pub fn message(address: &str, subject: &str, issued_at: u64) -> String {
    format!("Thrue-Term wallet proof\nWallet: {}\nAccount: did:t3n:{subject}\nIssued: {issued_at}", address.to_ascii_lowercase())
}

fn keccak(data: &[u8]) -> [u8; 32] {
    Keccak256::digest(data).into()
}

/// The lowercase 0x address that signed `message`, or None when the signature cannot be read.
pub fn recover(message: &str, signature: &str) -> Option<String> {
    let bytes = hex::decode(signature.strip_prefix("0x")?).ok()?;
    if bytes.len() != 65 {
        return None;
    }
    let v = match bytes[64] {
        27 | 28 => bytes[64] - 27,
        0 | 1 => bytes[64],
        _ => return None,
    };
    let mut prefixed = format!("\x19Ethereum Signed Message:\n{}", message.len()).into_bytes();
    prefixed.extend_from_slice(message.as_bytes());
    let digest = keccak(&prefixed);
    let sig = Signature::from_slice(&bytes[..64]).ok()?;
    let key = VerifyingKey::recover_from_prehash(&digest, &sig, RecoveryId::from_byte(v)?).ok()?;
    let point = key.to_encoded_point(false);
    Some(format!("0x{}", hex::encode(&keccak(&point.as_bytes()[1..])[12..])))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovers_a_known_metamask_signature() {
        // eth_sign test vector: key 0x4c0883a6…, the well-known web3.js example
        let key = k256::ecdsa::SigningKey::from_slice(&hex::decode("4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318").unwrap()).unwrap();
        let msg = "Some data";
        let mut prefixed = format!("\x19Ethereum Signed Message:\n{}", msg.len()).into_bytes();
        prefixed.extend_from_slice(msg.as_bytes());
        let (sig, rec) = key.sign_prehash_recoverable(&keccak(&prefixed)).unwrap();
        let mut raw = sig.to_bytes().to_vec();
        raw.push(rec.to_byte() + 27);
        assert_eq!(recover(msg, &format!("0x{}", hex::encode(raw))).as_deref(), Some("0x2c7536e3605d9c16a7a3d7b1898e529396a65c23"));
        assert_eq!(recover(msg, "0x12"), None);
    }
}
