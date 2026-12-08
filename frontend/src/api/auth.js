import { USE_MOCK } from './config';
import { request } from './http';
import { db } from '../mock/db';
import { delay } from '../mock/delay';

const SESSION_KEY = 'sentinelpay_mock_user_id';

function adaptAuthUser(raw) {
  if (!raw) return null;
  const holder = raw.holder || null;
  return {
    user_id: raw.id,
    id: raw.id,
    phone: raw.phone,
    email: raw.email ?? null,
    status: raw.status,
    roles: raw.roles || [],
    name: holder?.fullName || raw.fullName || raw.email || raw.phone,
    holder_id: holder?.id ?? null,
    holder_type: holder?.type ?? null,
    date_of_birth: holder?.dateOfBirth ?? null,
    address: holder?.address ?? '',
    kyc_status: holder?.kycStatus ?? null,
    created_at: raw.createdAt ?? null,
    last_login_at: raw.lastLoginAt ?? null,
    holder,
  };
}

export async function login(phone, password) {
  if (USE_MOCK) {
    await delay();
    const user = db.users.find((u) => u.phone === String(phone).trim());
    if (!user) {
      const err = new Error('Incorrect phone number or password.');
      err.code = 'INVALID_CREDENTIALS';
      throw err;
    }
    if (user.status !== 'ACTIVE') {
      const err = new Error(`Account is ${user.status.toLowerCase()}. Please contact support.`);
      err.code = 'USER_NOT_ACTIVE';
      throw err;
    }
    localStorage.setItem(SESSION_KEY, String(user.user_id));
    return user;
  }
  await request('POST', '/auth/login', { phone, password });
  return me();
}

export async function register(payload) {
  if (USE_MOCK) {
    await delay();
    const existing = db.users.find((u) => u.phone === String(payload.phone).trim());
    if (existing) {
      const err = new Error('An account with this phone number already exists.');
      err.code = 'PHONE_ALREADY_EXISTS';
      throw err;
    }

    const newUserId = db.users.length + 1;
    const now = new Date().toISOString();
    const newUser = {
      user_id: newUserId,
      phone: payload.phone,
      email: payload.email || null,
      name: payload.name,
      roles: ['CUSTOMER'],
      status: 'ACTIVE',
      date_of_birth: payload.date_of_birth,
      address: payload.address,
      kyc_status: 'UNVERIFIED',
      created_at: now,
      last_login_at: now,
    };
    db.users.push(newUser);

    // Auto-create customer wallet
    const newWalletId = db.wallets.length + 1;
    const newWallet = {
      wallet_id: newWalletId,
      user_id: newUserId,
      wallet_no: payload.phone,
      label: 'Main',
      status: 'ACTIVE',
      wallet_type: 'PERSONAL',
      opened_at: now,
    };
    db.wallets.push(newWallet);

    // Auto-create ledger account
    const newAcctId = db.ledgerAccounts.length + 1;
    db.ledgerAccounts.push({
      ledger_account_id: newAcctId,
      account_kind: 'WALLET',
      wallet_id: newWalletId,
      system_code: null,
      name: `Customer Wallet ${payload.phone} (Main)`,
      allow_negative: false,
    });

    // Default limits
    db.walletLimits.push(
      { wallet_id: newWalletId, limit_type: 'PER_TXN', max_amount: '25000.00', effective_from: now.slice(0, 10), effective_to: null },
      { wallet_id: newWalletId, limit_type: 'DAILY', max_amount: '50000.00', effective_from: now.slice(0, 10), effective_to: null },
      { wallet_id: newWalletId, limit_type: 'MONTHLY', max_amount: '200000.00', effective_from: now.slice(0, 10), effective_to: null }
    );

    return newUser;
  }
  return request('POST', '/auth/register', {
    fullName: payload.fullName ?? payload.name,
    phone: payload.phone,
    dateOfBirth: payload.dateOfBirth ?? payload.date_of_birth,
    address: payload.address,
    password: payload.password,
  });
}

export async function logout() {
  if (USE_MOCK) {
    await delay(100);
    localStorage.removeItem(SESSION_KEY);
    return { success: true };
  }
  return request('POST', '/auth/logout');
}

export async function me() {
  if (USE_MOCK) {
    await delay(150);
    const storedId = localStorage.getItem(SESSION_KEY);
    if (!storedId) {
      return null;
    }
    const user = db.users.find((u) => u.user_id === Number(storedId));
    return user || null;
  }
  const res = await request('GET', '/auth/me');
  return adaptAuthUser(res);
}

export async function updateProfile(payload) {
  if (USE_MOCK) {
    await delay(250);
    const storedId = localStorage.getItem(SESSION_KEY);
    const user = db.users.find((u) => u.user_id === Number(storedId));
    if (user) {
      if (payload.address !== undefined) user.address = payload.address;
      if (payload.email !== undefined) user.email = payload.email;
    }
    return user || null;
  }
  const body = {};
  if (payload.address !== undefined) body.address = payload.address;
  if (payload.email !== undefined) body.email = payload.email;
  const res = await request('PATCH', '/me', body);
  return adaptAuthUser(res);
}

export async function changePassword({ currentPassword, newPassword }) {
  if (USE_MOCK) {
    await delay(300);
    return { message: 'Password updated successfully.' };
  }
  return request('PATCH', '/me/password', { currentPassword, newPassword });
}
