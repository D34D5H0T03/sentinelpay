import React, { useEffect, useState } from 'react';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import StatusBadge from '../../components/ui/StatusBadge';
import KeyValue, { KeyValueRow } from '../../components/ui/KeyValue';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/ui/Toast';
import { formatDate } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import { utf8ByteLength } from '../../lib/validators';
import * as authApi from '../../api/auth';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();

  const [address, setAddress] = useState(user?.address || '');
  const [email, setEmail] = useState(user?.email || '');
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    setAddress(user?.address || '');
    setEmail(user?.email || '');
  }, [user?.address, user?.email]);

  // Change password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  const hasHolderProfile = user?.holder_id != null;

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 120)) {
      showToast('Enter a valid email address (max 120 characters).', 'error');
      return;
    }

    const payload = {
      email: cleanEmail || null,
    };

    if (hasHolderProfile) {
      const cleanAddress = address.trim();
      if (cleanAddress.length < 2 || cleanAddress.length > 255) {
        showToast('Address must be 2 to 255 characters.', 'error');
        return;
      }
      payload.address = cleanAddress;
    }

    setProfileSaving(true);
    try {
      await authApi.updateProfile(payload);
      showToast('Profile details updated successfully.', 'success');
      await refreshUser();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError('');

    if (!currentPassword) {
      setPasswordError('Current password is required.');
      return;
    }
    if (!newPassword || newPassword.length < 8 || utf8ByteLength(newPassword) > 72) {
      setPasswordError('New password must be 8 to 72 UTF-8 bytes.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setPasswordSaving(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password changed successfully.', 'success');
    } catch (err) {
      setPasswordError(getErrorMessage(err));
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        title="Profile & settings"
        subtitle="Manage your personal information, address, and login credentials"
      />

      {/* Account Info Card with KYC Badge */}
      <Card title="Account details">
        {hasHolderProfile && (
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div>
              <span className="text-12 font-medium text-text-muted uppercase tracking-wider block">
                Identity verification status
              </span>
              <span className="text-14 text-text mt-0.5 block">
                Verification is required to unlock maximum daily transaction limits.
              </span>
            </div>
            <StatusBadge status={user?.kyc_status || 'UNVERIFIED'} />
          </div>
        )}

        <KeyValue className="py-2">
          <KeyValueRow label="Full name" value={user?.name || '—'} />
          <KeyValueRow label="Phone number" value={user?.phone} mono />
          <KeyValueRow label="Email address" value={user?.email || 'Not provided'} />
          {hasHolderProfile && <KeyValueRow label="Date of birth" value={user?.date_of_birth || '—'} />}
          <KeyValueRow label="Account created" value={formatDate(user?.created_at)} />
        </KeyValue>
      </Card>

      {/* Editable Contact & Address Card */}
      <Card
        title="Contact & address"
        subtitle={
          hasHolderProfile
            ? 'Update your email address and residential correspondence details'
            : 'Update the email address associated with your account'
        }
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <Input
            label="Email address (optional)"
            type="email"
            maxLength={120}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />

          {hasHolderProfile && (
            <Input
              label="Street and area address"
              value={address}
              minLength={2}
              maxLength={255}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="House, Road, Area, District"
              required
            />
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="secondary"
              loading={profileSaving}
              loadingText="Saving..."
            >
              Save contact details
            </Button>
          </div>
        </form>
      </Card>

      {/* Change Password Card */}
      <Card title="Change password" subtitle="Keep your mobile financial account secure">
        <form onSubmit={handleChangePassword} className="space-y-4">
          {passwordError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {passwordError}
            </div>
          )}

          <Input
            label="Current password"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="••••••••"
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="New password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              required
            />

            <Input
              label="Confirm new password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repeat new password"
              required
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              loading={passwordSaving}
              loadingText="Updating..."
            >
              Change password
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
