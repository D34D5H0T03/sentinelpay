import { USE_MOCK } from './config';
import { request } from './http';
import { db } from '../mock/db';
import { delay } from '../mock/delay';
import { me } from './auth';

function adaptBeneficiary(b) {
  if (!b) return b;
  return {
    beneficiary_id: b.beneficiaryId,
    owner_holder_id: b.ownerHolderId,
    wallet_id: b.walletId,
    wallet_no: b.walletNo,
    wallet_status: b.walletStatus,
    wallet_type: b.walletType,
    nickname: b.nickname,
    holder_name: b.holderName,
    created_at: b.createdAt,
  };
}

export async function list() {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    if (!currentUser) return [];

    return db.beneficiaries.filter((b) => b.owner_user_id === currentUser.user_id);
  }
  const rows = await request('GET', '/beneficiaries');
  return Array.isArray(rows) ? rows.map(adaptBeneficiary) : [];
}

export async function create({ nickname, walletNo }) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    if (!currentUser) throw new Error('Unauthorized');

    const targetWallet = db.wallets.find((w) => w.wallet_no === String(walletNo).trim());
    if (!targetWallet) {
      const err = new Error('Recipient wallet not found.');
      err.code = 'DESTINATION_NOT_FOUND';
      throw err;
    }

    const holder = db.users.find((u) => u.user_id === targetWallet.user_id);
    const newId = db.beneficiaries.length + 1;
    const newBen = {
      beneficiary_id: newId,
      owner_user_id: currentUser.user_id,
      wallet_no: targetWallet.wallet_no,
      nickname: nickname.trim(),
      holder_name: holder ? holder.name : 'Unknown',
      created_at: new Date().toISOString(),
    };

    db.beneficiaries.push(newBen);
    return newBen;
  }
  const created = await request('POST', '/beneficiaries', { nickname, walletNo });
  return adaptBeneficiary(created);
}

export async function update(id, { nickname }) {
  if (USE_MOCK) {
    await delay();
    const item = db.beneficiaries.find((b) => b.beneficiary_id === Number(id));
    if (!item) {
      const err = new Error('Beneficiary not found.');
      err.code = 'NOT_FOUND';
      throw err;
    }
    item.nickname = nickname.trim();
    return item;
  }
  const updated = await request('PATCH', `/beneficiaries/${id}`, { nickname });
  return adaptBeneficiary(updated);
}

export async function remove(id) {
  if (USE_MOCK) {
    await delay();
    const index = db.beneficiaries.findIndex((b) => b.beneficiary_id === Number(id));
    if (index !== -1) {
      db.beneficiaries.splice(index, 1);
    }
    return { success: true };
  }
  return request('DELETE', `/beneficiaries/${id}`);
}
