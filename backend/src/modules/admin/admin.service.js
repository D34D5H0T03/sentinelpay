import { TXN_TYPES, WALLET_TYPES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { isPositiveMoney } from "../../lib/money.js";

import { recordAudit } from "../audit/audit.service.js";
import { postTransfer } from "../ledger/ledger.service.js";
import { findWalletByNo } from "../wallets/wallets.service.js";

// Load e-money float from SETTLEMENT into an agent's AGENT_FLOAT wallet and record an audit log.
export async function loadFloat(user, payload) {
  if (!isPositiveMoney(payload.amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const wallet = await findWalletByNo(payload.agentWalletNo);

  // sp_post_transfer does not enforce wallet type; prevent loading SETTLEMENT into PERSONAL wallets.
  if (!wallet || wallet.walletType !== WALLET_TYPES.AGENT_FLOAT) {
    throw new AppError("DESTINATION_NOT_FOUND", {
      message: "Agent float wallet was not found.",
    });
  }

  const { httpStatus, isDuplicate, transaction } = await postTransfer({
    type: TXN_TYPES.FLOAT_LOAD,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: "SETTLEMENT",
    destRef: wallet.walletNo,
    amount: payload.amount,
    note: `Float load to ${wallet.walletNo}`,
  });

  // sp_post_transfer owns its own transaction, so audit only newly completed loads.
  if (!isDuplicate) {
    await recordAudit(null, {
      actorUserId: user.id,
      action: "FLOAT_LOAD",
      entityType: "WALLET",
      entityId: wallet.walletId,
      oldValues: null,
      newValues: {
        transactionId: transaction.transactionId,
        referenceNo: transaction.referenceNo,
        agentWalletNo: wallet.walletNo,
        amount: transaction.amount,
      },
    });
  }

  return {
    httpStatus,
    transaction,
  };
}
