# Asset Status Correction

An Admin or Storeman with manage permission for the asset's warehouse may correct
any status to another status from Edit Asset. This includes incorrectly imported
SOLD or BORROW assets. Changing status shows a required Status Correction Reason
(up to 2,000 characters), separate from the asset's existing Remark.

The API rechecks warehouse permission and role, reason, Ready stock quantity and
transaction state. Assets with an active request, reservation or lock, a
dispatched/completed sale, or an outstanding dispatched borrow/using item must
be resolved through the transaction workflow instead. This is a data correction,
not a sale or borrow return flow.

The update and audit entry are atomic. Asset Status History records old/new status,
the reason, actor identity, timestamp, Stock Code and before/after quantities.
Previous history is preserved and the new entry appears on Asset Details.
User role cannot make corrections. Normal transaction workflow rules remain
unchanged. No database migration is required.
