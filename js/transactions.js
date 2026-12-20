// ============================================================
// CASH IN
// ============================================================

// Blocks duplicate submissions while a cloud save is still in flight.
let savingCashIn = false;
let savingCashOut = false;
let savingBackdate = false;

function openCashInModal(transactionId) {
    if (transactionId && !requireManager()) return;
    const form = document.getElementById('cashinForm');
    form.reset();
    document.getElementById('cashinEditId').value = '';
    const dateInput = document.getElementById('cashinDate');
    dateInput.value = todayStr();
    populateStaffDropdowns();

    if (transactionId) {
        const t = data.transactions.find(t => t.id === transactionId && t.type === 'cashIn');
        if (t) {
            document.getElementById('cashinEditId').value = t.id;
            document.getElementById('cashinDate').value = t.date || '';
            document.getElementById('cashinPb').value = data.customers.find(customer => customer.id === t.customerId)?.pbNumber || t.pbNumber || '';
            document.getElementById('cashinCustomer').value = t.customerId || '';
            document.getElementById('cashinAmount').value = t.amount || '';
            document.getElementById('cashinReceivedBy').value = t.receivedBy || '';
            document.getElementById('cashinProxyName').value = t.proxyName || '';
            document.getElementById('cashinProxyPhone').value = t.proxyPhone || '';
        }
    }
    dateInput.min = dateInput.value;
    dateInput.max = dateInput.value;
    populateCustomerDropdowns();
    matchCustomerByPb('cashin');
    openModal('cashinModal');
}

async function saveCashIn(e) {
    e.preventDefault();
    if (!requireAuth()) return;
    if (savingCashIn) return;
    const id = document.getElementById('cashinEditId').value;
    const date = document.getElementById('cashinDate').value;
    const pbNumber = document.getElementById('cashinPb').value;
    const customerId = Number(document.getElementById('cashinCustomer').value);
    const amount = parseFloat(document.getElementById('cashinAmount').value);
    const receivedBy = getCurrentUser().name;
    const proxyName = document.getElementById('cashinProxyName').value.trim();
    const proxyPhone = document.getElementById('cashinProxyPhone').value.trim();
    const customer = data.customers.find(item => Number(item.pbNumber || item.id) === Number(pbNumber));

    const expectedDate = id
        ? data.transactions.find(t => t.id === Number(id) && t.type === 'cashIn')?.date
        : todayStr();
    if (!date || date !== expectedDate) {
        showToast(id ? 'Transaction date cannot be changed.' : 'Cash In date must be today.', 'error');
        return;
    }

    if (!date || !pbNumber || !customer || customer.id !== customerId || isNaN(amount) || amount <= 0 || !receivedBy) {
        showToast('Enter a valid PB number that matches an existing customer.', 'error');
        return;
    }

    if (id) {
        // Lowering an existing Cash In must not push the customer below the minimum balance.
        const balanceWithout = data.transactions
            .filter(t => t.customerId === customerId && t.id !== Number(id))
            .reduce((total, t) => total + (t.type === 'cashIn' ? Number(t.amount) : -Number(t.amount)), 0);
        const minimumBalance = getMinimumBalance();
        if (balanceWithout + amount < minimumBalance) {
            showToast(`This would drop ${getCustomerName(customerId)} below the minimum balance of GH₵ ${minimumBalance.toFixed(2)}.`, 'error');
            return;
        }
    }

    savingCashIn = true;
    try {
        if (id) {
            const existing = data.transactions.find(t => t.id === Number(id));
            if (existing) {
                const values = { ...existing, date, pbNumber: Number(pbNumber), customerId, amount, receivedBy, proxyName, proxyPhone };
                let updated;
                if (cloudReady()) {
                    try {
                        updated = await cloudUpdateTransaction(existing.id, values);
                    } catch (error) {
                        showToast(cloudError(error, 'Unable to update Cash In.'), 'error');
                        return;
                    }
                } else {
                    updated = values;
                }
                data.transactions[data.transactions.indexOf(existing)] = updated;
                showToast('Cash In updated.', 'success');
            }
        } else {
            const transaction = {
                id: genId(),
                date,
                type: 'cashIn',
                pbNumber: Number(pbNumber),
                customerId,
                amount,
                receivedBy: receivedBy || '—',
                issuedBy: '',
                proxyName,
                proxyPhone,
                createdAt: new Date().toISOString()
            };
            if (cloudReady()) {
                try { data.transactions.push(await cloudAddTransaction(transaction)); }
                catch (error) { showToast(cloudError(error, 'Unable to record cash in.'), 'error'); return; }
            } else data.transactions.push(transaction);
        }

        saveData();
        closeModal('cashinModal');
        renderCashIn();
        updateDashboard();
    } finally {
        savingCashIn = false;
    }
}

function renderCashIn() {
    const tbody = document.getElementById('cashinTableBody');
    if (!tbody) return;
    
    const filterDate = document.getElementById('cashinFilterDate')?.value || '';

    let transactions = data.transactions.filter(t => t.type === 'cashIn');
    if (filterDate) {
        transactions = transactions.filter(t => t.date === filterDate);
    }
    transactions.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);

    if (transactions.length === 0) {
        tbody.innerHTML = `
            <tr><td colspan="6">
                <div class="empty-state" style="padding:32px 20px;">
                    <i class="fas fa-arrow-down"></i>
                    <h3>No Cash In records</h3>
                    <p>Record your first payment.</p>
                </div>
            </td></tr>
        `;
        const label = document.getElementById('cashinTotalLabel');
        if (label) label.textContent = '0 transactions';
        return;
    }

    let html = '';
    let total = 0;
    transactions.forEach(t => {
        total += Number(t.amount);
        html += `
            <tr>
                <td>${formatDate(t.date)}${timeTag(t)}${backdateFlag(t)}</td>
                <td><button class="link-button" onclick="showCustomerHistory(${t.customerId})" title="View customer transaction history">#${t.pbNumber}</button></td>
                <td>${escapeHtml(getCustomerName(t.customerId))}</td>
                <td class="text-success fw-600">GH₵ ${Number(t.amount).toFixed(2)}</td>
                <td>${escapeHtml(t.receivedBy || '—')}${t.proxyName ? `<br><small class="text-muted">By: ${escapeHtml(t.proxyName)}${t.proxyPhone ? ` (${escapeHtml(t.proxyPhone)})` : ''}</small>` : ''}</td>
                <td style="text-align:center;">
                    ${isManager() ? `<button class="btn btn-outline btn-xs" onclick="openCashInModal(${t.id})"><i class="fas fa-edit"></i></button>
                    <button class="btn btn-danger btn-xs" onclick="deleteTransaction(${t.id},'cashIn')"><i class="fas fa-trash"></i></button>` : '—'}
                </td>
            </tr>
        `;
    });

    html += `
        <tr class="table-total">
            <td colspan="3" style="text-align:right;">TOTAL</td>
            <td class="text-success fw-600">GH₵ ${total.toFixed(2)}</td>
            <td colspan="2"></td>
        </tr>
    `;

    tbody.innerHTML = html;
    const label = document.getElementById('cashinTotalLabel');
    if (label) label.textContent = `${transactions.length} transactions`;
}

// ============================================================
// CASH OUT
// ============================================================

function openCashOutModal(transactionId) {
    if (transactionId && !requireManager()) return;
    const form = document.getElementById('cashoutForm');
    form.reset();
    document.getElementById('cashoutEditId').value = '';
    const dateInput = document.getElementById('cashoutDate');
    dateInput.value = todayStr();
    populateStaffDropdowns();

    if (transactionId) {
        const t = data.transactions.find(t => t.id === transactionId && t.type === 'cashOut');
        if (t) {
            document.getElementById('cashoutEditId').value = t.id;
            document.getElementById('cashoutDate').value = t.date || '';
            document.getElementById('cashoutPb').value = data.customers.find(customer => customer.id === t.customerId)?.pbNumber || t.pbNumber || '';
            document.getElementById('cashoutCustomer').value = t.customerId || '';
            document.getElementById('cashoutAmount').value = t.amount || '';
            document.getElementById('cashoutIssuedBy').value = t.issuedBy || '';
            document.getElementById('cashoutProxyName').value = t.proxyName || '';
            document.getElementById('cashoutProxyPhone').value = t.proxyPhone || '';
        }
    }
    dateInput.min = dateInput.value;
    dateInput.max = dateInput.value;
    populateCustomerDropdowns();
    matchCustomerByPb('cashout');
    openModal('cashoutModal');
}

async function saveCashOut(e) {
    e.preventDefault();
    if (!requireAuth()) return;
    if (savingCashOut) return;
    const id = document.getElementById('cashoutEditId').value;
    const date = document.getElementById('cashoutDate').value;
    const pbNumber = document.getElementById('cashoutPb').value;
    const customerId = Number(document.getElementById('cashoutCustomer').value);
    const amount = parseFloat(document.getElementById('cashoutAmount').value);
    const issuedBy = getCurrentUser().name;
    const proxyName = document.getElementById('cashoutProxyName').value.trim();
    const proxyPhone = document.getElementById('cashoutProxyPhone').value.trim();
    const customer = data.customers.find(item => Number(item.pbNumber || item.id) === Number(pbNumber));

    const expectedDate = id
        ? data.transactions.find(t => t.id === Number(id) && t.type === 'cashOut')?.date
        : todayStr();
    if (!date || date !== expectedDate) {
        showToast(id ? 'Transaction date cannot be changed.' : 'Cash Out date must be today.', 'error');
        return;
    }

    if (!date || !pbNumber || !customer || customer.id !== customerId || isNaN(amount) || amount <= 0 || !issuedBy) {
        showToast('Enter a valid PB number that matches an existing customer.', 'error');
        return;
    }

    if (!cloudReady()) {
        let balance = getCustomerBalance(customerId);
        const existing = id ? data.transactions.find(t => t.id === Number(id) && t.type === 'cashOut') : null;
        if (existing?.customerId === customerId) balance += Number(existing.amount);
        const minimumBalance = getMinimumBalance();
        if (balance - amount < minimumBalance) {
            showToast(`This would drop ${getCustomerName(customerId)} below the minimum balance of GH₵ ${minimumBalance.toFixed(2)}. Available to withdraw: GH₵ ${Math.max(0, balance - minimumBalance).toFixed(2)}`, 'error');
            return;
        }
    }

    savingCashOut = true;
    try {
        if (id) {
            const existing = data.transactions.find(t => t.id === Number(id));
            if (existing) {
                const values = { ...existing, date, pbNumber: Number(pbNumber), customerId, amount, issuedBy, proxyName, proxyPhone };
                let updated;
                if (cloudReady()) {
                    try {
                        updated = await cloudUpdateTransaction(existing.id, values);
                    } catch (error) {
                        showToast(cloudError(error, 'Unable to update Cash Out.'), 'error');
                        return;
                    }
                } else {
                    updated = values;
                }
                data.transactions[data.transactions.indexOf(existing)] = updated;
                showToast('Cash Out updated.', 'success');
            }
        } else {
            const transaction = {
                id: genId(),
                date,
                type: 'cashOut',
                pbNumber: Number(pbNumber),
                customerId,
                amount,
                receivedBy: '',
                issuedBy: issuedBy || '—',
                proxyName,
                proxyPhone,
                createdAt: new Date().toISOString()
            };
            if (cloudReady()) {
                try { data.transactions.push(await cloudAddTransaction(transaction)); }
                catch (error) { showToast(cloudError(error, 'Unable to record cash out.'), 'error'); return; }
            } else data.transactions.push(transaction);
            showToast(`Cash Out of GH₵ ${amount.toFixed(2)} recorded.`, 'success');
        }

        saveData();
        closeModal('cashoutModal');
        renderCashOut();
        updateDashboard();
    } finally {
        savingCashOut = false;
    }
}

function renderCashOut() {
    const tbody = document.getElementById('cashoutTableBody');
    if (!tbody) return;
    const filterDate = document.getElementById('cashoutFilterDate')?.value || '';

    let transactions = data.transactions.filter(t => t.type === 'cashOut');
    if (filterDate) {
        transactions = transactions.filter(t => t.date === filterDate);
    }
    transactions.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);

    if (transactions.length === 0) {
        tbody.innerHTML = `
            <tr><td colspan="6">
                <div class="empty-state" style="padding:32px 20px;">
                    <i class="fas fa-arrow-up"></i>
                    <h3>No Cash Out records</h3>
                    <p>Record your first receipt.</p>
                </div>
            </td></tr>
        `;
        const label = document.getElementById('cashoutTotalLabel');
        if (label) label.textContent = '0 transactions';
        return;
    }

    let html = '';
    let total = 0;
    transactions.forEach(t => {
        total += Number(t.amount);
        html += `
            <tr>
                <td>${formatDate(t.date)}${timeTag(t)}${backdateFlag(t)}</td>
                <td><button class="link-button" onclick="showCustomerHistory(${t.customerId})" title="View customer transaction history">#${t.pbNumber}</button></td>
                <td>${escapeHtml(getCustomerName(t.customerId))}</td>
                <td class="text-danger fw-600">GH₵ ${Number(t.amount).toFixed(2)}</td>
                <td>${escapeHtml(t.issuedBy || '—')}${t.proxyName ? `<br><small class="text-muted">For: ${escapeHtml(t.proxyName)}${t.proxyPhone ? ` (${escapeHtml(t.proxyPhone)})` : ''}</small>` : ''}</td>
                <td style="text-align:center;">
                    ${isManager() ? `<button class="btn btn-outline btn-xs" onclick="openCashOutModal(${t.id})"><i class="fas fa-edit"></i></button>
                    <button class="btn btn-danger btn-xs" onclick="deleteTransaction(${t.id},'cashOut')"><i class="fas fa-trash"></i></button>` : '—'}
                </td>
            </tr>
        `;
    });

    html += `
        <tr class="table-total">
            <td colspan="3" style="text-align:right;">TOTAL</td>
            <td class="text-danger fw-600">GH₵ ${total.toFixed(2)}</td>
            <td colspan="2"></td>
        </tr>
    `;

    tbody.innerHTML = html;
    const label = document.getElementById('cashoutTotalLabel');
    if (label) label.textContent = `${transactions.length} transactions`;
}

// ============================================================
// BACKDATE ENTRY (manager only)
// ============================================================

// Marks entries whose transaction date is earlier than the day they were recorded.
function backdateFlag(t) {
    const recorded = (t.createdAt || '').slice(0, 10);
    if (!t.date || !recorded || t.date >= recorded) return '';
    return ' <span class="backdate-flag" title="Backdated entry — recorded after the transaction date"><i class="fas fa-clock-rotate-left"></i></span>';
}

function openBackdateModal() {
    if (!requireManager()) return;
    const form = document.getElementById('backdateForm');
    form.reset();
    // Past dates only — today's entries belong in the normal Cash In/Out forms.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const max = yesterday.toISOString().split('T')[0];
    const dateInput = document.getElementById('backdateDate');
    dateInput.value = max;
    dateInput.max = max;
    populateCustomerDropdowns();
    matchCustomerByPb('backdate');
    openModal('backdateModal');
}

async function saveBackdate(e) {
    e.preventDefault();
    if (!requireManager()) return;
    if (savingBackdate) return;
    const date = document.getElementById('backdateDate').value;
    const type = document.getElementById('backdateType').value;
    const pbNumber = document.getElementById('backdatePb').value;
    const customerId = Number(document.getElementById('backdateCustomer').value);
    const amount = parseFloat(document.getElementById('backdateAmount').value);
    const reason = document.getElementById('backdateReason').value.trim();
    const proxyName = document.getElementById('backdateProxyName').value.trim();
    const proxyPhone = document.getElementById('backdateProxyPhone').value.trim();
    const staffName = getCurrentUser().name;
    const customer = data.customers.find(item => Number(item.pbNumber || item.id) === Number(pbNumber));

    if (!date || date >= todayStr()) {
        showToast('Backdated entries must use a date before today. Use the normal Cash In/Out forms for today\'s transactions.', 'error');
        return;
    }
    if (!pbNumber || !customer || customer.id !== customerId || isNaN(amount) || amount <= 0 || !staffName) {
        showToast('Enter a valid PB number that matches an existing customer.', 'error');
        return;
    }
    if (reason.length < 3) {
        showToast('Give a short reason for this backdated entry.', 'error');
        return;
    }

    if (type === 'cashOut' && !cloudReady()) {
        // A backdated withdrawal still spends from the customer's current balance.
        const balance = getCustomerBalance(customerId);
        const minimumBalance = getMinimumBalance();
        if (balance - amount < minimumBalance) {
            showToast(`This would drop ${getCustomerName(customerId)} below the minimum balance of GH₵ ${minimumBalance.toFixed(2)}. Available to withdraw: GH₵ ${Math.max(0, balance - minimumBalance).toFixed(2)}`, 'error');
            return;
        }
    }

    savingBackdate = true;
    try {
        const transaction = {
            id: genId(),
            date,
            type,
            pbNumber: Number(pbNumber),
            customerId,
            amount,
            receivedBy: type === 'cashIn' ? staffName : '',
            issuedBy: type === 'cashOut' ? staffName : '',
            proxyName,
            proxyPhone,
            createdAt: new Date().toISOString(),
            backdateReason: reason
        };
        if (cloudReady()) {
            try { data.transactions.push(await cloudAddBackdatedTransaction(transaction)); }
            catch (error) { showToast(cloudError(error, 'Unable to record backdated entry.'), 'error'); return; }
        } else data.transactions.push(transaction);
        saveData();
        closeModal('backdateModal');
        renderCashIn();
        renderCashOut();
        updateDashboard();
        showToast(`Backdated ${type === 'cashIn' ? 'Cash In' : 'Cash Out'} of GH₵ ${amount.toFixed(2)} recorded for ${formatDate(date)}.`, 'success');
    } finally {
        savingBackdate = false;
    }
}

// ============================================================
// DELETE TRANSACTION
// ============================================================

async function deleteTransaction(id, type) {
    if (!isManager()) {
        showToast('Only the manager can delete transaction records.', 'error');
        return;
    }
    const t = data.transactions.find(t => t.id === id);
    if (!t) return;
    if (t.type === 'cashIn') {
        // Removing a Cash In must not push the customer below the minimum balance.
        const balance = data.transactions
            .filter(x => x.customerId === t.customerId && x.id !== t.id)
            .reduce((total, x) => total + (x.type === 'cashIn' ? Number(x.amount) : -Number(x.amount)), 0);
        const minimumBalance = getMinimumBalance();
        if (balance < minimumBalance) {
            showToast(`Deleting this Cash In would drop ${getCustomerName(t.customerId)} below the minimum balance of GH₵ ${minimumBalance.toFixed(2)}.`, 'error');
            return;
        }
    }
    if (!confirm(`Delete this ${type === 'cashIn' ? 'Cash In' : 'Cash Out'} record?`)) return;
    try {
        if (cloudReady()) await cloudDeleteTransaction(id);
        data.transactions = data.transactions.filter(t => t.id !== id);
    } catch (error) {
        showToast(cloudError(error, 'Unable to delete transaction.'), 'error');
        return;
    }
    saveData();
    if (type === 'cashIn') renderCashIn();
    else renderCashOut();
    updateDashboard();
    showToast('Transaction deleted.', 'warning');
}