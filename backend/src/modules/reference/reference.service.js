import { db } from "../../config/db.js";
import {
  ROLES,
  USER_STATUSES,
  HOLDER_TYPES,
  KYC_STATUSES,
  WALLET_TYPES,
  WALLET_STATUSES,
  LIMIT_TYPES,
  TXN_TYPES,
  TXN_STATUSES,
  LEDGER_ACCOUNT_KINDS,
  JOURNAL_STATUSES,
  LEDGER_SIDES,
  RISK_RULES,
  RISK_SEVERITIES,
  ALERT_STATUSES,
  CASE_STATUSES,
  CASE_OUTCOMES,
  CASE_EVENT_TYPES,
  SUPPORT_REQUEST_TYPES,
  SUPPORT_REQUEST_STATUSES,
} from "../../lib/constants.js";

import {
  listRoles,
  listWalletTypes,
  listTransactionTypes,
  listActiveFeeRules,
  listRiskRules,
} from "./reference.repository.js";

// Build the full reference payload from database lookup tables and shared enum constants.
export async function getReferenceData() {
  const [roles, walletTypes, transactionTypes, feeRules, riskRules] =
    await Promise.all([
      listRoles(db),
      listWalletTypes(db),
      listTransactionTypes(db),
      listActiveFeeRules(db),
      listRiskRules(db),
    ]);

  return {
    roles,
    walletTypes,
    transactionTypes,
    feeRules,
    riskRules,
    enums: {
      roles: Object.values(ROLES),
      userStatuses: Object.values(USER_STATUSES),
      holderTypes: Object.values(HOLDER_TYPES),
      kycStatuses: Object.values(KYC_STATUSES),
      walletTypes: Object.values(WALLET_TYPES),
      walletStatuses: Object.values(WALLET_STATUSES),
      limitTypes: Object.values(LIMIT_TYPES),
      transactionTypes: Object.values(TXN_TYPES),
      transactionStatuses: Object.values(TXN_STATUSES),
      ledgerAccountKinds: Object.values(LEDGER_ACCOUNT_KINDS),
      journalStatuses: Object.values(JOURNAL_STATUSES),
      ledgerSides: Object.values(LEDGER_SIDES),
      riskRules: Object.values(RISK_RULES),
      riskSeverities: Object.values(RISK_SEVERITIES),
      alertStatuses: Object.values(ALERT_STATUSES),
      caseStatuses: Object.values(CASE_STATUSES),
      caseOutcomes: Object.values(CASE_OUTCOMES),
      caseEventTypes: Object.values(CASE_EVENT_TYPES),
      supportRequestTypes: Object.values(SUPPORT_REQUEST_TYPES),
      supportRequestStatuses: Object.values(SUPPORT_REQUEST_STATUSES),
    },
  };
}
