import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  Users,
  Receipt,
  ArrowRight,
  FileText,
  CheckCircle,
  PieChart,
  Printer,
  X,
  Save,
  ArrowLeft,
} from 'lucide-react';

// Import from your local firebase file
import { auth, db } from './firebase';
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  addDoc,
  query,
  onSnapshot,
  deleteDoc,
  doc,
  updateDoc,
  where,
} from 'firebase/firestore';

// --- Configuration ---
const PREDEFINED_USERS = [
  {
    id: 'u1',
    name: 'Amit Garg',
    initials: 'AG',
    color: 'bg-blue-100 text-blue-700',
  },
  {
    id: 'u2',
    name: 'Amit Chopra',
    initials: 'AC',
    color: 'bg-green-100 text-green-700',
  },
  {
    id: 'u3',
    name: 'Rajeev Beotra',
    initials: 'RB',
    color: 'bg-purple-100 text-purple-700',
  },
  {
    id: 'u4',
    name: 'Vivek Khanna',
    initials: 'VK',
    color: 'bg-orange-100 text-orange-700',
  },
];

const CURRENCIES = [
  { code: 'INR', symbol: '₹' },
  { code: 'USD', symbol: '$' },
  { code: 'EUR', symbol: '€' },
  { code: 'GBP', symbol: '£' },
];

// --- Helper Functions ---
const formatMoney = (amount, currencyCode = 'INR') => {
  const symbol =
    CURRENCIES.find((c) => c.code === currencyCode)?.symbol || currencyCode;
  return `${symbol}${Math.abs(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
};

const formatDate = (dateString) => {
  if (!dateString) return '';
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

// --- Algorithms ---
const simplifyDebts = (balances) => {
  const people = Object.keys(balances);
  let netAmounts = people.map((p) => ({ id: p, amount: balances[p] }));
  const transactions = [];

  netAmounts = netAmounts.filter((p) => Math.abs(p.amount) > 0.01);

  while (netAmounts.length > 1) {
    netAmounts.sort((a, b) => a.amount - b.amount);
    const maxDebtor = netAmounts[0];
    const maxCreditor = netAmounts[netAmounts.length - 1];

    if (
      Math.abs(maxDebtor.amount) < 0.01 &&
      Math.abs(maxCreditor.amount) < 0.01
    )
      break;

    const amount = Math.min(Math.abs(maxDebtor.amount), maxCreditor.amount);
    transactions.push({
      from: maxDebtor.id,
      to: maxCreditor.id,
      amount: amount,
    });

    maxDebtor.amount += amount;
    maxCreditor.amount -= amount;
    netAmounts = netAmounts.filter((p) => Math.abs(p.amount) > 0.01);
  }
  return transactions;
};

// --- Components ---

const AddExpenseModal = ({
  trip,
  expenseToEdit,
  onClose,
  onSave,
  users,
  currentUserProfile,
}) => {
  const [description, setDescription] = useState(
    expenseToEdit?.description || ''
  );
  const [amount, setAmount] = useState(expenseToEdit?.amount || '');
  const [date, setDate] = useState(
    expenseToEdit?.date || new Date().toISOString().split('T')[0]
  );
  const [payerId, setPayerId] = useState(
    expenseToEdit?.payerId || currentUserProfile || trip.participants[0]
  );
  const [splitType, setSplitType] = useState(
    expenseToEdit?.splitType || 'equal'
  );

  const [splits, setSplits] = useState(() => {
    if (!expenseToEdit) return {};
    if (expenseToEdit.splitType === 'percentage' && expenseToEdit.amount) {
      const converted = {};
      trip.participants.forEach((uid) => {
        converted[uid] =
          ((expenseToEdit.splits[uid] || 0) / expenseToEdit.amount) * 100;
      });
      return converted;
    }
    return expenseToEdit.splits;
  });

  useEffect(() => {
    if (!expenseToEdit && Object.keys(splits).length === 0) {
      const initialSplits = {};
      trip.participants.forEach((uid) => (initialSplits[uid] = 0));
      setSplits(initialSplits);
    }
  }, []);

  useEffect(() => {
    if (splitType === 'equal' && amount) {
      const numParticipants = trip.participants.length;
      const share = parseFloat(amount) / numParticipants;
      const newSplits = {};
      trip.participants.forEach((uid) => (newSplits[uid] = share));
      setSplits(newSplits);
    }
  }, [amount, splitType, trip.participants]);

  const handleSplitChange = (userId, newValue) => {
    const val = parseFloat(newValue) || 0;
    const oldVal = splits[userId] || 0;
    const diff = val - oldVal;
    const newSplits = { ...splits, [userId]: val };

    const otherParticipants = trip.participants.filter((id) => id !== userId);
    if (otherParticipants.length > 0) {
      const correction = diff / otherParticipants.length;
      otherParticipants.forEach((otherId) => {
        newSplits[otherId] = Math.max(
          0,
          (newSplits[otherId] || 0) - correction
        );
      });
    }
    setSplits(newSplits);
  };

  const handleTypeChange = (newType) => {
    if (newType === splitType) return;
    const total = parseFloat(amount) || 0;
    if (total > 0) {
      if (newType === 'percentage') {
        const newSplits = {};
        trip.participants.forEach(
          (uid) => (newSplits[uid] = ((splits[uid] || 0) / total) * 100)
        );
        setSplits(newSplits);
      } else if (splitType === 'percentage') {
        const newSplits = {};
        trip.participants.forEach(
          (uid) => (newSplits[uid] = ((splits[uid] || 0) / 100) * total)
        );
        setSplits(newSplits);
      }
    }
    setSplitType(newType);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const totalAmount = parseFloat(amount);
    let calculatedSplits = {};

    if (splitType === 'equal') {
      const share = totalAmount / trip.participants.length;
      trip.participants.forEach((uid) => (calculatedSplits[uid] = share));
    } else if (splitType === 'amount') {
      const sum = Object.values(splits).reduce((a, b) => a + b, 0);
      if (Math.abs(sum - totalAmount) > 1) {
        alert(`Split amounts (${sum}) must match total (${totalAmount})`);
        return;
      }
      calculatedSplits = splits;
    } else if (splitType === 'percentage') {
      const sum = Object.values(splits).reduce((a, b) => a + b, 0);
      if (Math.abs(sum - 100) > 1) {
        alert(`Percentages (${sum}%) must equal 100%`);
        return;
      }
      trip.participants.forEach(
        (uid) => (calculatedSplits[uid] = (splits[uid] / 100) * totalAmount)
      );
    }

    onSave({
      description,
      amount: totalAmount,
      date,
      payerId,
      splitType,
      splits: calculatedSplits,
    });
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in duration-200">
        <div className="px-6 py-4 border-b bg-gray-50 flex justify-between items-center">
          <h2 className="text-xl font-bold text-gray-800">
            {expenseToEdit ? 'Edit Expense' : 'Add New Expense'}
          </h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-200 rounded-full"
          >
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Description
              </label>
              <div className="relative">
                <Receipt
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                  size={18}
                />
                <input
                  type="text"
                  required
                  placeholder="e.g. Dinner at Taj"
                  className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Amount ({trip.currency})
              </label>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Date
              </label>
              <input
                type="date"
                required
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Paid By
              </label>
              <select
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                value={payerId}
                onChange={(e) => setPayerId(e.target.value)}
              >
                {trip.participants.map((uid) => {
                  const user = users.find((u) => u.id === uid);
                  return (
                    <option key={uid} value={uid}>
                      {user?.name}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <div className="bg-gray-50 p-4 rounded-lg border border-gray-100">
            <div className="flex gap-4 mb-4 border-b border-gray-200 pb-2">
              {['equal', 'amount', 'percentage'].map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => handleTypeChange(type)}
                  className={`pb-2 text-sm font-medium capitalize transition-colors ${
                    splitType === type
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {type === 'equal'
                    ? 'Split Equally'
                    : type === 'amount'
                    ? 'By Amount'
                    : 'By Percentage'}
                </button>
              ))}
            </div>
            <div className="space-y-3">
              {trip.participants.map((uid) => {
                const user = users.find((u) => u.id === uid);
                return (
                  <div key={uid} className="flex items-center gap-3">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${user?.color}`}
                    >
                      {user?.initials}
                    </div>
                    <span className="flex-1 text-sm font-medium text-gray-700">
                      {user?.name}
                    </span>
                    <div className="w-32">
                      {splitType === 'equal' ? (
                        <div className="text-right text-sm text-gray-600 font-mono">
                          {formatMoney(splits[uid] || 0, trip.currency)}
                        </div>
                      ) : (
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            step={splitType === 'percentage' ? '1' : '0.01'}
                            className="w-full pl-2 pr-8 py-1 text-right border rounded text-sm focus:ring-1 focus:ring-blue-500 outline-none"
                            value={
                              splits[uid]
                                ? Math.round(splits[uid] * 100) / 100
                                : ''
                            }
                            onChange={(e) =>
                              handleSplitChange(uid, e.target.value)
                            }
                          />
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 text-xs">
                            {splitType === 'percentage' ? '%' : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-gray-600 font-medium hover:bg-gray-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-blue-600 text-white font-medium hover:bg-blue-700 rounded-lg shadow-sm flex items-center gap-2"
            >
              <Save size={18} /> Save Expense
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const ReportView = ({ trip, expenses, users, settlements, onClose }) => {
  const [reportType, setReportType] = useState('master');

  const userStats = useMemo(() => {
    const stats = {};
    trip.participants.forEach((uid) => {
      stats[uid] = { paid: 0, share: 0, net: 0, transactions: [] };
    });
    expenses.forEach((exp) => {
      if (stats[exp.payerId]) stats[exp.payerId].paid += exp.amount;
      Object.entries(exp.splits).forEach(([uid, share]) => {
        if (stats[uid]) {
          stats[uid].share += share;
          stats[uid].transactions.push({
            date: exp.date,
            description: exp.description,
            totalAmount: exp.amount,
            payerId: exp.payerId,
            yourShare: share,
          });
        }
      });
    });
    Object.keys(stats).forEach((uid) => {
      stats[uid].net = stats[uid].paid - stats[uid].share;
    });
    return stats;
  }, [expenses, trip.participants]);

  const handlePrint = () => window.print();

  const ReportHeader = ({ title }) => (
    <div className="mb-8 border-b-2 border-gray-800 pb-4">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 uppercase tracking-wide">
            {title}
          </h1>
          <p className="text-gray-600 mt-2">
            Trip: <span className="font-semibold">{trip.name}</span>
          </p>
        </div>
        <div className="text-right text-sm text-gray-500">
          <p>Generated on {new Date().toLocaleDateString()}</p>
          <p>{trip.participants.length} Participants</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-white z-[100] overflow-auto">
      <div className="sticky top-0 bg-gray-800 text-white p-4 flex justify-between items-center print:hidden shadow-lg">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="flex items-center gap-2 hover:text-gray-300"
          >
            <ArrowLeft size={20} /> Back to App
          </button>
          <div className="h-6 w-px bg-gray-600"></div>
          <div className="flex gap-2">
            {['master', 'executive', 'partner'].map((type) => (
              <button
                key={type}
                onClick={() => setReportType(type)}
                className={`px-3 py-1 rounded capitalize ${
                  reportType === type ? 'bg-blue-600' : 'hover:bg-gray-700'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>
        <button
          onClick={handlePrint}
          className="bg-white text-gray-900 px-4 py-2 rounded font-bold flex items-center gap-2 hover:bg-gray-100"
        >
          <Printer size={18} /> Print / Save PDF
        </button>
      </div>

      <div className="max-w-4xl mx-auto p-12 print:p-0 print:max-w-none">
        {(reportType === 'executive' || reportType === 'master') && (
          <div className="mb-12 break-after-page">
            <ReportHeader title="Executive Settlement Summary" />
            <div className="grid grid-cols-2 gap-8 mb-12">
              <div className="bg-green-50 p-6 rounded-lg border border-green-100 print:border-gray-300 print:bg-white">
                <h3 className="font-bold text-lg mb-4 text-green-800 print:text-black">
                  Who Pays? (Simplified)
                </h3>
                <ul className="space-y-3">
                  {settlements.map((s, idx) => {
                    const fromUser = users.find((u) => u.id === s.from);
                    const toUser = users.find((u) => u.id === s.to);
                    return (
                      <li
                        key={idx}
                        className="flex items-center justify-between border-b border-green-200 pb-2 print:border-gray-200"
                      >
                        <span className="font-medium">{fromUser?.name}</span>
                        <div className="flex items-center gap-2 text-gray-500 px-2">
                          <span className="text-xs">pays</span>
                          <ArrowRight size={14} />
                        </div>
                        <span className="font-medium">{toUser?.name}</span>
                        <span className="font-bold font-mono ml-4">
                          {formatMoney(s.amount, trip.currency)}
                        </span>
                      </li>
                    );
                  })}
                  {settlements.length === 0 && (
                    <li className="text-gray-500 italic">
                      No settlements needed. Everyone is even!
                    </li>
                  )}
                </ul>
              </div>
              <div className="bg-gray-50 p-6 rounded-lg border border-gray-100 print:border-gray-300 print:bg-white">
                <h3 className="font-bold text-lg mb-4 text-gray-800 print:text-black">
                  Net Positions
                </h3>
                <ul className="space-y-3">
                  {trip.participants.map((uid) => {
                    const user = users.find((u) => u.id === uid);
                    const net = userStats[uid].net;
                    return (
                      <li
                        key={uid}
                        className="flex justify-between items-center"
                      >
                        <span className="text-gray-700">{user?.name}</span>
                        <span
                          className={`font-mono font-bold ${
                            net > 0
                              ? 'text-green-600'
                              : net < 0
                              ? 'text-red-600'
                              : 'text-gray-400'
                          }`}
                        >
                          {net > 0 ? '+' : ''}
                          {formatMoney(net, trip.currency)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        )}

        {reportType === 'master' && (
          <div className="mb-12">
            <h2 className="text-2xl font-bold mb-6 text-gray-800 uppercase border-b-2 border-gray-200 pb-2">
              Full Transaction History
            </h2>
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-gray-100 text-gray-700 print:bg-gray-50">
                  <th className="p-3">Date</th>
                  <th className="p-3">Description</th>
                  <th className="p-3">Payer</th>
                  <th className="p-3 text-right">Total</th>
                  {trip.participants.map((uid) => (
                    <th key={uid} className="p-3 text-right w-24">
                      {users.find((u) => u.id === uid)?.initials}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {expenses
                  .sort((a, b) => new Date(a.date) - new Date(b.date))
                  .map((exp) => {
                    const payer = users.find((u) => u.id === exp.payerId);
                    return (
                      <tr key={exp.id}>
                        <td className="p-3 whitespace-nowrap text-gray-600">
                          {formatDate(exp.date)}
                        </td>
                        <td className="p-3 font-medium text-gray-900">
                          {exp.description}
                        </td>
                        <td className="p-3 text-gray-700">{payer?.name}</td>
                        <td className="p-3 text-right font-bold text-gray-900">
                          {formatMoney(exp.amount, trip.currency)}
                        </td>
                        {trip.participants.map((uid) => (
                          <td
                            key={uid}
                            className="p-3 text-right text-gray-500 font-mono text-xs"
                          >
                            {exp.splits[uid]
                              ? formatMoney(exp.splits[uid], trip.currency)
                              : '-'}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {(reportType === 'partner' || reportType === 'master') && (
          <div className="space-y-12">
            {trip.participants.map((uid) => {
              const user = users.find((u) => u.id === uid);
              const stats = userStats[uid];
              if (stats.transactions.length === 0) return null;
              return (
                <div
                  key={uid}
                  className="break-inside-avoid mb-8 border rounded-lg p-6 print:border-gray-300"
                >
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-xl font-bold text-gray-800 flex items-center gap-3">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs ${user?.color} print:border`}
                      >
                        {user?.initials}
                      </span>
                      {user?.name} Report
                    </h3>
                    <div className="text-right">
                      <div className="text-xs text-gray-500 uppercase">
                        Net Position
                      </div>
                      <div
                        className={`text-lg font-bold ${
                          stats.net >= 0 ? 'text-green-600' : 'text-red-600'
                        }`}
                      >
                        {stats.net >= 0 ? 'Gets back ' : 'Owes '}{' '}
                        {formatMoney(Math.abs(stats.net), trip.currency)}
                      </div>
                    </div>
                  </div>
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 border-b print:bg-white">
                      <tr>
                        <th className="p-2 text-left">Date</th>
                        <th className="p-2 text-left">Item</th>
                        <th className="p-2 text-left">Paid By</th>
                        <th className="p-2 text-right">Their Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.transactions.map((t, i) => (
                        <tr
                          key={i}
                          className="border-b border-gray-100 last:border-0"
                        >
                          <td className="p-2 text-gray-600">
                            {formatDate(t.date)}
                          </td>
                          <td className="p-2">{t.description}</td>
                          <td className="p-2 text-gray-600">
                            {t.payerId === uid
                              ? 'Self'
                              : users.find((u) => u.id === t.payerId)?.name}
                          </td>
                          <td className="p-2 text-right font-mono text-gray-800">
                            {formatMoney(t.yourShare, trip.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-gray-50 font-bold border-t print:bg-white">
                      <tr>
                        <td colSpan="3" className="p-2 text-right">
                          Total Consumed:
                        </td>
                        <td className="p-2 text-right">
                          {formatMoney(stats.share, trip.currency)}
                        </td>
                      </tr>
                      <tr>
                        <td colSpan="3" className="p-2 text-right">
                          Total Paid Out:
                        </td>
                        <td className="p-2 text-right">
                          {formatMoney(stats.paid, trip.currency)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const TripCard = ({ trip, users, onClick }) => (
  <div
    onClick={onClick}
    className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-md transition-shadow cursor-pointer group"
  >
    <div className="flex justify-between items-start mb-4">
      <div>
        <h3 className="text-xl font-bold text-gray-900 group-hover:text-blue-600 transition-colors">
          {trip.name}
        </h3>
        <p className="text-sm text-gray-500 mt-1">
          {new Date(trip.createdAt).toLocaleDateString()}
        </p>
      </div>
      <div
        className={`p-2 rounded-full ${
          trip.status === 'settled'
            ? 'bg-green-100 text-green-600'
            : 'bg-blue-50 text-blue-600'
        }`}
      >
        {trip.status === 'settled' ? (
          <CheckCircle size={20} />
        ) : (
          <ArrowRight size={20} />
        )}
      </div>
    </div>
    <div className="flex items-center gap-2 mt-4">
      <div className="flex -space-x-2">
        {trip.participants.slice(0, 4).map((uid) => {
          const user = users.find((u) => u.id === uid);
          return (
            <div
              key={uid}
              className={`w-8 h-8 rounded-full border-2 border-white flex items-center justify-center text-[10px] font-bold ${user?.color}`}
              title={user?.name}
            >
              {user?.initials}
            </div>
          );
        })}
      </div>
      <span className="text-sm text-gray-500 ml-2">
        {trip.participants.length} Travelers
      </span>
    </div>
  </div>
);

const CreateTripModal = ({ onClose, onSave, users }) => {
  const [name, setName] = useState('');
  const [selectedUsers, setSelectedUsers] = useState(users.map((u) => u.id));
  const [currency, setCurrency] = useState('INR');

  const toggleUser = (uid) => {
    if (selectedUsers.includes(uid)) {
      if (selectedUsers.length > 1)
        setSelectedUsers(selectedUsers.filter((id) => id !== uid));
    } else {
      setSelectedUsers([...selectedUsers, uid]);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      name,
      participants: selectedUsers,
      currency,
      status: 'active',
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6">
        <h2 className="text-xl font-bold mb-4">Start New Trip</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Trip Name</label>
            <input
              required
              className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 outline-none"
              placeholder="e.g. Goa Vacation 2024"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Currency</label>
            <select
              className="w-full border rounded-lg p-2"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-2">Travelers</label>
            <div className="space-y-2">
              {users.map((user) => (
                <div
                  key={user.id}
                  onClick={() => toggleUser(user.id)}
                  className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer border transition-colors ${
                    selectedUsers.includes(user.id)
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${user.color}`}
                  >
                    {user.initials}
                  </div>
                  <span className="font-medium text-gray-700">{user.name}</span>
                  {selectedUsers.includes(user.id) && (
                    <CheckCircle size={16} className="ml-auto text-blue-600" />
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-3 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              Create Trip
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// --- Main App Component ---

export default function TripManager() {
  const [user, setUser] = useState(null);
  const [currentUserProfile, setCurrentUserProfile] = useState('u1');
  const [view, setView] = useState('dashboard');
  const [activeTrip, setActiveTrip] = useState(null);
  const [trips, setTrips] = useState([]);
  const [expenses, setExpenses] = useState([]);

  const [showCreateTrip, setShowCreateTrip] = useState(false);
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expenseToEdit, setExpenseToEdit] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [showUserSelect, setShowUserSelect] = useState(false);

  useEffect(() => {
    const savedProfile = localStorage.getItem('trip_manager_profile');
    if (savedProfile) setCurrentUserProfile(savedProfile);
  }, []);

  useEffect(() => {
    signInAnonymously(auth);
    return onAuthStateChanged(auth, setUser);
  }, []);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'trips'));
    return onSnapshot(
      q,
      (snap) => {
        const loadedTrips = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        loadedTrips.sort(
          (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
        );
        setTrips(loadedTrips);
      },
      (err) => console.error('Trips sync error', err)
    );
  }, [user]);

  useEffect(() => {
    if (!user || !activeTrip) return;
    const q = query(
      collection(db, 'expenses'),
      where('tripId', '==', activeTrip.id)
    );
    return onSnapshot(
      q,
      (snap) => {
        const loadedExpenses = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        }));
        loadedExpenses.sort((a, b) => new Date(b.date) - new Date(a.date));
        setExpenses(loadedExpenses);
      },
      (err) => console.error('Expenses sync error', err)
    );
  }, [user, activeTrip]);

  const settlements = useMemo(() => {
    if (!activeTrip || expenses.length === 0) return [];
    const balances = {};
    activeTrip.participants.forEach((uid) => (balances[uid] = 0));
    expenses.forEach((exp) => {
      balances[exp.payerId] += exp.amount;
      Object.entries(exp.splits).forEach(([uid, amount]) => {
        if (balances[uid] !== undefined) balances[uid] -= amount;
      });
    });
    return simplifyDebts(balances);
  }, [activeTrip, expenses]);

  const tripTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);

  const handleProfileChange = (uid) => {
    setCurrentUserProfile(uid);
    localStorage.setItem('trip_manager_profile', uid);
    setShowUserSelect(false);
  };

  const handleCreateTrip = async (tripData) => {
    if (!user) return;
    await addDoc(collection(db, 'trips'), {
      ...tripData,
      createdBy: currentUserProfile,
    });
    setShowCreateTrip(false);
  };

  const handleSaveExpense = async (expenseData) => {
    if (!user || !activeTrip) return;
    const data = { ...expenseData, tripId: activeTrip.id };
    if (expenseToEdit) {
      await updateDoc(doc(db, 'expenses', expenseToEdit.id), data);
    } else {
      await addDoc(collection(db, 'expenses'), data);
    }
    setShowAddExpense(false);
    setExpenseToEdit(null);
  };

  const handleDeleteExpense = async (id) => {
    if (!user || !activeTrip) return;
    if (confirm('Are you sure you want to delete this expense?')) {
      await deleteDoc(doc(db, 'expenses', id));
    }
  };

  const openTrip = (trip) => {
    setActiveTrip(trip);
    setView('trip');
  };

  if (showReport && activeTrip) {
    return (
      <ReportView
        trip={activeTrip}
        expenses={expenses}
        users={PREDEFINED_USERS}
        settlements={settlements}
        onClose={() => setShowReport(false)}
      />
    );
  }

  const currentUser = PREDEFINED_USERS.find((u) => u.id === currentUserProfile);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans">
      <header className="bg-white border-b sticky top-0 z-30 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {view === 'trip' && (
              <button
                onClick={() => setView('dashboard')}
                className="p-2 hover:bg-gray-100 rounded-full text-gray-500"
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <div className="bg-blue-600 text-white p-2 rounded-lg">
              <Users size={20} />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-gray-800 hidden sm:block">
              {view === 'trip' ? activeTrip?.name : 'Trip Expense Manager'}
            </h1>
          </div>
          <div className="flex items-center gap-4">
            {view === 'trip' && (
              <button
                onClick={() => setShowReport(true)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg transition-colors border border-gray-200"
              >
                <PieChart size={16} /> Reports & PDF
              </button>
            )}
            <div className="relative">
              <button
                onClick={() => setShowUserSelect(!showUserSelect)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-all ${
                  showUserSelect
                    ? 'border-blue-500 ring-2 ring-blue-100'
                    : 'border-gray-200 hover:border-blue-300'
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${currentUser?.color}`}
                >
                  {currentUser?.initials}
                </div>
                <span className="text-sm font-medium hidden sm:block">
                  {currentUser?.name.split(' ')[0]}
                </span>
              </button>
              {showUserSelect && (
                <div className="absolute right-0 top-full mt-2 w-48 bg-white rounded-xl shadow-xl border border-gray-100 p-2 z-50 animate-in fade-in slide-in-from-top-2">
                  <div className="text-xs font-bold text-gray-400 px-2 py-1 uppercase">
                    Identify Yourself
                  </div>
                  {PREDEFINED_USERS.map((u) => (
                    <button
                      key={u.id}
                      onClick={() => handleProfileChange(u.id)}
                      className={`w-full text-left flex items-center gap-3 p-2 rounded-lg hover:bg-gray-50 ${
                        currentUserProfile === u.id
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-gray-700'
                      }`}
                    >
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${u.color}`}
                      >
                        {u.initials}
                      </div>
                      <span className="text-sm font-medium">{u.name}</span>
                      {currentUserProfile === u.id && (
                        <CheckCircle size={14} className="ml-auto" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-8">
        {view === 'dashboard' && (
          <div>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-bold text-gray-700">All Trips</h2>
              <button
                onClick={() => setShowCreateTrip(true)}
                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium flex items-center gap-2 shadow-sm transition-all"
              >
                <Plus size={18} /> New Trip
              </button>
            </div>
            {trips.length === 0 ? (
              <div className="text-center py-20 bg-white rounded-xl border border-dashed border-gray-300">
                <div className="mx-auto w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center text-blue-500 mb-4">
                  <Receipt size={32} />
                </div>
                <h3 className="text-lg font-medium text-gray-900">
                  No trips found
                </h3>
                <p className="text-gray-500 mt-1 mb-6">
                  Create a trip to start splitting expenses with friends.
                </p>
                <button
                  onClick={() => setShowCreateTrip(true)}
                  className="text-blue-600 font-medium hover:underline"
                >
                  Create your first trip
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {trips.map((trip) => (
                  <TripCard
                    key={trip.id}
                    trip={trip}
                    users={PREDEFINED_USERS}
                    onClick={() => openTrip(trip)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
        {view === 'trip' && activeTrip && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
                <div className="flex justify-between items-center mb-6">
                  <div>
                    <h2 className="text-xl font-bold text-gray-800">
                      Expenses
                    </h2>
                    <p className="text-sm text-gray-500">
                      Total Spent: {formatMoney(tripTotal, activeTrip.currency)}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setExpenseToEdit(null);
                      setShowAddExpense(true);
                    }}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium flex items-center gap-2 shadow-sm"
                  >
                    <Plus size={18} /> Add Expense
                  </button>
                </div>
                <div className="space-y-4">
                  {expenses.length === 0 ? (
                    <div className="text-center py-12 text-gray-500">
                      No expenses added yet.
                    </div>
                  ) : (
                    expenses.map((exp) => {
                      const payer = PREDEFINED_USERS.find(
                        (u) => u.id === exp.payerId
                      );
                      return (
                        <div
                          key={exp.id}
                          className="group flex items-center justify-between p-4 rounded-lg hover:bg-gray-50 border border-transparent hover:border-gray-100 transition-all"
                        >
                          <div className="flex items-center gap-4">
                            <div className="flex flex-col items-center justify-center w-12 h-12 bg-gray-100 rounded-lg text-gray-500 text-xs">
                              <span className="font-bold text-lg leading-none">
                                {new Date(exp.date).getDate()}
                              </span>
                              <span>
                                {new Date(exp.date).toLocaleString('default', {
                                  month: 'short',
                                })}
                              </span>
                            </div>
                            <div>
                              <h4 className="font-bold text-gray-800">
                                {exp.description}
                              </h4>
                              <p className="text-sm text-gray-500">
                                <span className="font-medium text-gray-700">
                                  {payer?.name}
                                </span>{' '}
                                paid{' '}
                                {formatMoney(exp.amount, activeTrip.currency)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="text-right hidden sm:block">
                              <div className="text-xs text-gray-400">
                                Your Share
                              </div>
                              <div className="text-xs font-medium px-2 py-0.5 bg-gray-100 rounded-full text-gray-600 capitalize">
                                {exp.splitType}
                              </div>
                            </div>
                            <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                onClick={() => {
                                  setExpenseToEdit(exp);
                                  setShowAddExpense(true);
                                }}
                                className="p-2 text-blue-600 hover:bg-blue-50 rounded"
                              >
                                <Edit2 size={16} />
                              </button>
                              <button
                                onClick={() => handleDeleteExpense(exp.id)}
                                className="p-2 text-red-600 hover:bg-red-50 rounded"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
            <div className="space-y-6">
              <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
                <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                  <FileText size={20} className="text-green-600" /> Net
                  Settlements
                </h3>
                {settlements.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <CheckCircle
                      size={48}
                      className="text-green-500 mb-2 opacity-20"
                    />
                    <p className="text-gray-400 text-sm">
                      Everyone is settled up!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {settlements.map((s, i) => {
                      const fromUser = PREDEFINED_USERS.find(
                        (u) => u.id === s.from
                      );
                      const toUser = PREDEFINED_USERS.find(
                        (u) => u.id === s.to
                      );
                      return (
                        <div
                          key={i}
                          className="flex items-center justify-between p-3 bg-gray-50 rounded-lg text-sm"
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${fromUser?.color}`}
                            >
                              {fromUser?.initials}
                            </div>
                            <span className="text-gray-500">pays</span>
                            <div
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${toUser?.color}`}
                            >
                              {toUser?.initials}
                            </div>
                          </div>
                          <span className="font-bold text-gray-900">
                            {formatMoney(s.amount, activeTrip.currency)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="mt-6 pt-4 border-t border-gray-100">
                  <button
                    onClick={() => setShowReport(true)}
                    className="w-full py-2 text-center text-blue-600 text-sm font-medium hover:bg-blue-50 rounded-lg transition-colors"
                  >
                    View Full Report
                  </button>
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-4">
                  Travelers
                </h3>
                <div className="space-y-3">
                  {activeTrip.participants.map((uid) => {
                    const user = PREDEFINED_USERS.find((u) => u.id === uid);
                    return (
                      <div key={uid} className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${user?.color}`}
                        >
                          {user?.initials}
                        </div>
                        <span className="text-gray-700 font-medium">
                          {user?.name}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
      {showCreateTrip && (
        <CreateTripModal
          users={PREDEFINED_USERS}
          onClose={() => setShowCreateTrip(false)}
          onSave={handleCreateTrip}
        />
      )}
      {showAddExpense && activeTrip && (
        <AddExpenseModal
          trip={activeTrip}
          users={PREDEFINED_USERS}
          expenseToEdit={expenseToEdit}
          currentUserProfile={currentUserProfile}
          onClose={() => {
            setShowAddExpense(false);
            setExpenseToEdit(null);
          }}
          onSave={handleSaveExpense}
        />
      )}
    </div>
  );
}
