import {
  Banner,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { Ellipsis } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useHouseholdMutation } from '../api/queries';
import { useHousehold } from '../hooks/useHousehold';
import { HOUSEHOLD_ROLES, NON_OWNER_ROLES } from '../types';
import { errorKey } from '../utils/errorKey';
import { initials } from '../utils/initials';
import { roleChangeKey, roleChangeQuestion } from '../utils/roleChange';

import { ConfirmHouseholdAction } from './ConfirmHouseholdAction';
import { ConvertMemberDialog } from './ConvertMemberDialog';
import { DepartureNotices } from './DepartureNotices';
import { RenameMemberDialog } from './RenameMemberDialog';

import type { Household, HouseholdMember, HouseholdRole } from '../types';
import type { RoleChangeQuestion } from '../utils/roleChange';

interface PendingRole {
  personId: string;
  name: string;
  role: HouseholdRole;
  question: RoleChangeQuestion;
}

interface HouseholdMembersProps {
  household: Household;
  /** Whoever may add a managed member may also rename one. */
  canAdd: boolean;
  /** Own row: leaving has its own dialog and wording. */
  onLeave: () => void;
}

export function HouseholdMembers({ household, canAdd, onLeave }: HouseholdMembersProps) {
  const { t } = useTranslation('household');
  const { myPersonId } = useHousehold();
  const mutation = useHouseholdMutation();
  const toast = useToast();
  const [pending, setPending] = useState<PendingRole | null>(null);
  const [removing, setRemoving] = useState<HouseholdMember | null>(null);
  const [renaming, setRenaming] = useState<HouseholdMember | null>(null);
  const [converting, setConverting] = useState<HouseholdMember | null>(null);
  const owner = household.myRole === 'Owner';
  const ownerCount = household.members.filter((member) => member.role === 'Owner').length;

  const roleChanged = (name: string, role: HouseholdRole) => {
    toast.success(t('role_changed', { name, role: t(`roles.${role}`) }));
  };

  const changeRole = (member: HouseholdMember, role: HouseholdRole) => {
    // An older refusal must not stay beside a newer change, whichever way that one is made.
    mutation.reset();
    const question = roleChangeQuestion(member.role as HouseholdRole, role);
    if (question) {
      setPending({ personId: member.personId, name: member.displayName, role, question });
      return;
    }
    mutation.mutateAsync({ kind: 'role', id: household.id, personId: member.personId, role }).then(
      () => {
        roleChanged(member.displayName, role);
      },
      () => undefined, // shown through mutation.isError
    );
  };

  return (
    <>
      {mutation.isError && <Banner variant="error">{t(errorKey(mutation.error))}</Banner>}
      <ul className="divide-border divide-y">
        {household.members.map((member) => {
          // The last owner cannot be demoted or removed; the reason is stated once, beside Leave.
          const lastOwner = member.role === 'Owner' && ownerCount === 1;
          const you = member.personId === myPersonId;
          const canRename = canAdd && member.isManaged;
          return (
            <li
              key={member.personId}
              className="flex min-h-[68px] flex-wrap items-center gap-3 py-3"
            >
              <div
                aria-hidden="true"
                className="bg-tint text-foreground flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
              >
                {member.avatarUrl ? (
                  <img src={member.avatarUrl} alt="" className="size-full object-cover" />
                ) : (
                  initials(member.nickname ?? member.displayName)
                )}
              </div>
              {/* The basis sends the controls to their own line before the name gets squeezed. */}
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-semibold break-words">
                  {member.nickname ?? member.displayName}
                  {you ? <span className="text-text-2 font-normal"> {t('you')}</span> : null}
                </p>
                <p className="text-muted-foreground text-sm break-words">
                  {member.pendingEmail
                    ? t(member.awaitsAcceptance ? 'acceptance_label' : 'pending_label', {
                        email: member.pendingEmail,
                      })
                    : t(member.isManaged ? 'managed_label' : 'account_label')}
                </p>
              </div>
              <div className="ms-auto flex items-center gap-2">
                {owner ? (
                  <Select
                    aria-label={t('role_for', { name: member.displayName })}
                    value={member.role}
                    disabled={lastOwner || mutation.isPending}
                    onChange={(event) => {
                      changeRole(member, event.target.value as HouseholdRole);
                    }}
                  >
                    {(member.isManaged && member.role !== 'Owner'
                      ? NON_OWNER_ROLES
                      : HOUSEHOLD_ROLES
                    ).map((role) => (
                      <option key={role} value={role}>
                        {t(`roles.${role}`)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className="text-text-2 px-3 py-1 text-sm">{t(`roles.${member.role}`)}</span>
                )}
                {(owner || canRename) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="shrink-0"
                        disabled={lastOwner || mutation.isPending}
                        aria-label={t('person_actions', { name: member.displayName })}
                      >
                        <Ellipsis className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canRename && (
                        <DropdownMenuItem
                          aria-label={t('rename_person', { name: member.displayName })}
                          onSelect={() => {
                            mutation.reset();
                            setRenaming(member);
                          }}
                        >
                          {t('rename')}
                        </DropdownMenuItem>
                      )}
                      {owner && member.isManaged && (
                        <DropdownMenuItem
                          aria-label={t('convert_person', { name: member.displayName })}
                          onSelect={() => {
                            mutation.reset();
                            setConverting(member);
                          }}
                        >
                          {t('convert')}
                        </DropdownMenuItem>
                      )}
                      {owner && (
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          aria-label={
                            you ? t('leave') : t('remove_person', { name: member.displayName })
                          }
                          onSelect={() => {
                            mutation.reset();
                            if (you) onLeave();
                            else setRemoving(member);
                          }}
                        >
                          {t(you ? 'leave' : 'remove')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground border-border border-t pt-3 text-sm">{t('role_hint')}</p>
      {renaming && (
        <RenameMemberDialog
          householdId={household.id}
          member={renaming}
          onClose={() => {
            setRenaming(null);
          }}
        />
      )}
      {converting && (
        <ConvertMemberDialog
          householdId={household.id}
          member={converting}
          onClose={() => {
            setConverting(null);
          }}
        />
      )}
      {removing && (
        <ConfirmHouseholdAction
          title={t('remove_person', { name: removing.displayName })}
          description={t(removing.isManaged ? 'remove_managed_warning' : 'remove_warning')}
          action={{ kind: 'remove', id: household.id, personId: removing.personId }}
          onClose={() => {
            setRemoving(null);
          }}
        >
          <DepartureNotices
            personId={removing.personId}
            name={removing.displayName}
            isSelf={false}
          />
        </ConfirmHouseholdAction>
      )}
      {pending && (
        <ConfirmHouseholdAction
          title={t('role_change_title', { name: pending.name })}
          description={t(roleChangeKey(pending, pending.personId === myPersonId), {
            name: pending.name,
            role: t(`roles.${pending.role}`),
          })}
          action={{
            kind: 'role',
            id: household.id,
            personId: pending.personId,
            role: pending.role,
          }}
          onSuccess={() => {
            roleChanged(pending.name, pending.role);
          }}
          onClose={() => {
            setPending(null);
          }}
        />
      )}
    </>
  );
}
