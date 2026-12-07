import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import { AppError } from "../../lib/errors.js";
import { normalizeMoney, toPaisa } from "../../lib/money.js";

import { recordAudit } from "../audit/audit.service.js";
import {
  deleteFeeRuleRow,
  findFeeRuleById,
  findOverlappingFeeRule,
  findTransactionTypeIdByCode,
  insertFeeRule,
  listFeeRules as listFeeRulesRepo,
  updateFeeRuleRow,
} from "./fees.repository.js";

function assertValidFeeRuleBounds({
  minAmount,
  maxAmount,
  effectiveFrom,
  effectiveTo,
}) {
  if (toPaisa(maxAmount) < toPaisa(minAmount)) {
    throw new AppError("VALIDATION_ERROR", {
      message: "maxAmount must be greater than or equal to minAmount.",
      details: [
        {
          field: "maxAmount",
          message: "maxAmount must be greater than or equal to minAmount.",
        },
      ],
    });
  }

  if (effectiveTo && effectiveTo <= effectiveFrom) {
    throw new AppError("VALIDATION_ERROR", {
      message: "effectiveTo must be strictly after effectiveFrom.",
      details: [
        {
          field: "effectiveTo",
          message: "effectiveTo must be strictly after effectiveFrom.",
        },
      ],
    });
  }
}

export async function listFeeRules(conn = db) {
  return listFeeRulesRepo(conn);
}

export async function createFeeRule(user, payload) {
  const minAmount = normalizeMoney(payload.minAmount);
  const maxAmount = normalizeMoney(payload.maxAmount);
  const feeFlat = normalizeMoney(payload.feeFlat);
  const effectiveTo = payload.effectiveTo ?? null;

  assertValidFeeRuleBounds({
    minAmount,
    maxAmount,
    effectiveFrom: payload.effectiveFrom,
    effectiveTo,
  });

  return withTransaction(async (conn) => {
    const typeId = await findTransactionTypeIdByCode(conn, payload.typeCode);

    if (!typeId) {
      throw new AppError("UNKNOWN_TRANSACTION_TYPE");
    }

    const overlappingId = await findOverlappingFeeRule(conn, {
      typeId,
      minAmount,
      maxAmount,
      effectiveFrom: payload.effectiveFrom,
      effectiveTo,
    });

    if (overlappingId !== null) {
      throw new AppError("CONFLICT", {
        message: "This fee rule overlaps an existing amount and date range.",
      });
    }

    const feeRuleId = await insertFeeRule(conn, {
      typeId,
      minAmount,
      maxAmount,
      feeFlat,
      feePercent: payload.feePercent,
      effectiveFrom: payload.effectiveFrom,
      effectiveTo,
    });

    const created = await findFeeRuleById(conn, feeRuleId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "CREATE_FEE_RULE",
      entityType: "FEE_RULE",
      entityId: feeRuleId,
      oldValues: null,
      newValues: created,
    });

    return created;
  });
}

export async function updateFeeRule(user, feeRuleId, payload) {
  return withTransaction(async (conn) => {
    const existing = await findFeeRuleById(conn, feeRuleId);

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    const merged = {
      typeCode: payload.typeCode ?? existing.typeCode,
      minAmount:
        payload.minAmount !== undefined
          ? normalizeMoney(payload.minAmount)
          : existing.minAmount,
      maxAmount:
        payload.maxAmount !== undefined
          ? normalizeMoney(payload.maxAmount)
          : existing.maxAmount,
      feeFlat:
        payload.feeFlat !== undefined
          ? normalizeMoney(payload.feeFlat)
          : existing.feeFlat,
      feePercent: payload.feePercent ?? existing.feePercent,
      effectiveFrom: payload.effectiveFrom ?? existing.effectiveFrom,
      effectiveTo:
        payload.effectiveTo !== undefined
          ? payload.effectiveTo
          : existing.effectiveTo,
    };

    assertValidFeeRuleBounds(merged);

    const typeId = await findTransactionTypeIdByCode(conn, merged.typeCode);
    if (!typeId) {
      throw new AppError("UNKNOWN_TRANSACTION_TYPE");
    }

    const overlappingId = await findOverlappingFeeRule(conn, {
      typeId,
      minAmount: merged.minAmount,
      maxAmount: merged.maxAmount,
      effectiveFrom: merged.effectiveFrom,
      effectiveTo: merged.effectiveTo,
      excludeId: feeRuleId,
    });

    if (overlappingId !== null) {
      throw new AppError("CONFLICT", {
        message: "This fee rule overlaps an existing amount and date range.",
      });
    }

    await updateFeeRuleRow(conn, feeRuleId, {
      typeId,
      minAmount: merged.minAmount,
      maxAmount: merged.maxAmount,
      feeFlat: merged.feeFlat,
      feePercent: merged.feePercent,
      effectiveFrom: merged.effectiveFrom,
      effectiveTo: merged.effectiveTo,
    });

    const updated = await findFeeRuleById(conn, feeRuleId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_FEE_RULE",
      entityType: "FEE_RULE",
      entityId: feeRuleId,
      oldValues: existing,
      newValues: updated,
    });

    return updated;
  });
}

export async function removeFeeRule(user, feeRuleId) {
  return withTransaction(async (conn) => {
    const existing = await findFeeRuleById(conn, feeRuleId);

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    await deleteFeeRuleRow(conn, feeRuleId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "DELETE_FEE_RULE",
      entityType: "FEE_RULE",
      entityId: feeRuleId,
      oldValues: existing,
      newValues: null,
    });

    return { deleted: true };
  });
}
