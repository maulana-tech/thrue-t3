# DIDs

Every T3N identity that Thrue-T3 itself runs. None of them is a key; the keys are kept out of the repository.

| Role                                                                                   | DID                                                |
| -------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Tenant: runs the `thrue-gateway` contract (deployment 1433) and holds its private maps | `did:t3n:02153a2434e7972d33573f024aedfc530c76a3a3` |
| Organisation that owns the agents below                                                | `did:t3n:79e48b001b33ead7fdba8567f47a0675fb4a0754` |
| Server agent: signs calls for signed-in users who have no wallet of their own          | `did:t3n:b2a1a24b1116f8a38ed2c2d9d734bb269a74df69` |
| Trial agent 1: given to one trial user, funded once from the tenant                    | `did:t3n:7927940d879a7f8b651f232dc39bd7ed70e40d3b` |
| Trial agent 2: given to one trial user, funded once from the tenant                    | `did:t3n:aa320367478fbe2a069ee5490840b4007f5ba002` |
| Trial agent 3: given to one trial user, funded once from the tenant                    | `did:t3n:64acd350f5df4dcd90070fa87d10575b527c36db` |
| Trial agent 4: given to one trial user, funded once from the tenant                    | `did:t3n:26e889d8841114d29c081f41fba5b50443987e1e` |
| Trial agent 5: given to one trial user, funded once from the tenant                    | `did:t3n:6b97c8c6897c23524df9008a896d903498a33a8a` |
| Trial agent 6: given to one trial user, funded once from the tenant                    | `did:t3n:b166f7c1c825cc08b59707509abd161fdb73692d` |
| Trial agent 7: given to one trial user, funded once from the tenant                    | `did:t3n:ca2bc50889c79b5e6fb70ce847a8cfadac5d9730` |
| Trial agent 8: given to one trial user, funded once from the tenant                    | `did:t3n:0276f34dfed74142e3f6a46bc4a9c0fc04e4bf48` |
| Trial agent 9: given to one trial user, funded once from the tenant                    | `did:t3n:aed6233798f6ed5835a2ac7def8ae2b93ef0313c` |
| Trial agent 10: given to one trial user, funded once from the tenant                   | `did:t3n:b28ce7f5cef21bbc8c4d597d63138cc241f84355` |
| Trial agent 11: given to one trial user, funded once from the tenant                   | `did:t3n:76d77d4c89dc92288b98460560fe5c04d621a493` |
| Trial agent 12: given to one trial user, funded once from the tenant                   | `did:t3n:f83f7be68142fbb008dbd75d0bfdfac23024784e` |
| Trial agent 13: given to one trial user, funded once from the tenant                   | `did:t3n:e1d91daa25146b13748527d92df314ec1bbf46a2` |
| Trial agent 14: given to one trial user, funded once from the tenant                   | `did:t3n:13cf6d200e878db3d705eb4574379ed32452c160` |
| Trial agent 15: given to one trial user, funded once from the tenant                   | `did:t3n:23bd77988f0e3030e7bf654cd79fafcbff6681fd` |
| Trial agent 16: given to one trial user, funded once from the tenant                   | `did:t3n:1964c6a716d837d8789558464f647a0cf2b2c6ec` |
| Trial agent 17: given to one trial user, funded once from the tenant                   | `did:t3n:1bdf3626cd91988520cc43d9d28cc9b5754301ea` |
| Trial agent 18: given to one trial user, funded once from the tenant                   | `did:t3n:b928ad62ca6ef4872d25a0d86e37e69df2f13c8b` |
| Trial agent 19: given to one trial user, funded once from the tenant                   | `did:t3n:27883bddd2d3e9781be8da2b1f0fef8f61f305bc` |
| Trial agent 20: given to one trial user, funded once from the tenant                   | `did:t3n:8a1c006693f78aa9be2ea5d01065fb6f5a7f5034` |
| Quickstart tenant (first setup, from the T3N guide)                                    | `did:t3n:d9f03a1f9a504e0045d8545d5cacb4b6985f537c` |
| Quickstart organisation                                                                | `did:t3n:39246113f1537cccd59c92fa71452a40594ccb94` |
| Quickstart agent                                                                       | `did:t3n:830299394a464458efa03d472efc61164deb8860` |

People who connect their own T3N wallet call the contract under their own DID. The gateway's usage log keeps only a per-tenant hash of each caller, never the DID, so their calls are counted by the contract on T3N rather than listed here. Totals are at <https://thrue-seven.vercel.app/usage>.
