import { Ionicons } from '@expo/vector-icons';
import { formatInrDisplay, inrStringToPaise, paiseToInrDecimalString } from '@payme/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton } from '../../components/PrimaryButton';
import { theme } from '../../constants/theme';
import { ApiClientError, ExpenseDto, expensesApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

export default function ExpensesManagementScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const merchant = useAuthStore((s) => s.merchant);

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | undefined>(undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseDto | null>(null);

  const [categoryId, setCategoryId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [receiptUrl, setReceiptUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const categoriesQuery = useQuery({
    queryKey: ['expense-categories'],
    queryFn: () => expensesApi.categories(),
    enabled: Boolean(merchant),
  });

  const expensesQuery = useQuery({
    queryKey: ['expenses-list', selectedCategoryId, search],
    queryFn: () =>
      expensesApi.list({
        categoryId: selectedCategoryId,
        search: search.trim() || undefined,
        limit: 50,
      }),
    enabled: Boolean(merchant),
  });

  const openCreateModal = () => {
    const firstCat = categoriesQuery.data?.[0]?.id ?? '';
    setEditing(null);
    setCategoryId(firstCat);
    setAmountText('');
    setDescription('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setReceiptUrl('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: ExpenseDto) => {
    setEditing(item);
    setCategoryId(item.categoryId);
    setAmountText(paiseToInrDecimalString(item.amountPaise));
    setDescription(item.description ?? '');
    setExpenseDate(item.expenseDate.slice(0, 10));
    setReceiptUrl(item.receiptUrl ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const invalidateFinance = () => {
    void queryClient.invalidateQueries({ queryKey: ['expenses-list'] });
    void queryClient.invalidateQueries({ queryKey: ['analytics-pnl'] });
    void queryClient.invalidateQueries({ queryKey: ['analytics-daily'] });
    void queryClient.invalidateQueries({ queryKey: ['analytics-monthly'] });
  };

  const handleSave = async () => {
    setFormError(null);
    if (!categoryId) {
      setFormError('Select an expense category.');
      return;
    }

    let amountPaise = 0;
    try {
      amountPaise = inrStringToPaise(amountText);
    } catch {
      setFormError('Enter a valid amount in INR (e.g. 250).');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate.trim())) {
      setFormError('Enter date in YYYY-MM-DD format.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        categoryId,
        amountPaise,
        description: description.trim() || undefined,
        expenseDate: expenseDate.trim(),
        receiptUrl: receiptUrl.trim() || undefined,
      };
      if (editing) {
        await expensesApi.update(editing.id, payload);
      } else {
        await expensesApi.create(payload);
      }
      setModalOpen(false);
      invalidateFinance();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to save expense.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await expensesApi.remove(id);
      setModalOpen(false);
      invalidateFinance();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to delete expense.');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.topControls}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search expenses or categories..."
          value={search}
          onChangeText={setSearch}
        />
        <Pressable style={styles.addBtn} onPress={openCreateModal}>
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Add</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.catScroll}
        contentContainerStyle={styles.catChipsContent}
      >
        <Pressable
          onPress={() => setSelectedCategoryId(undefined)}
          style={[styles.chip, !selectedCategoryId && styles.chipActive]}
        >
          <Text style={[styles.chipText, !selectedCategoryId && styles.chipTextActive]}>All</Text>
        </Pressable>
        {(categoriesQuery.data ?? []).map((cat) => {
          const active = selectedCategoryId === cat.id;
          return (
            <Pressable
              key={cat.id}
              onPress={() => setSelectedCategoryId(cat.id)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {expensesQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={expensesQuery.data ?? []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.list,
            { paddingBottom: Math.max(insets.bottom, 20) + 12 },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No expenses recorded</Text>
              <Text style={styles.emptyBody}>
                Track rent, electricity, inventory stock, salaries, and daily shop costs here.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable style={styles.itemCard} onPress={() => openEditModal(item)}>
              <View style={styles.itemLeft}>
                <Text style={styles.itemCategory}>{item.category.name}</Text>
                <Text style={styles.itemDesc}>{item.description || 'No notes'}</Text>
                <Text style={styles.itemDate}>{item.expenseDate.slice(0, 10)}</Text>
              </View>
              <Text style={styles.itemAmount}>{formatInrDisplay(item.amountPaise)}</Text>
            </Pressable>
          )}
        />
      )}

      <Modal visible={modalOpen} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalCard} keyboardShouldPersistTaps="handled">
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{editing ? 'Edit Expense' : 'Add Expense'}</Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <Ionicons name="close" size={24} color={theme.colors.textPrimary} />
              </Pressable>
            </View>

            {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

            <Text style={styles.label}>Category</Text>
            <View style={styles.modalChipsWrap}>
              {(categoriesQuery.data ?? []).map((cat) => {
                const selected = categoryId === cat.id;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setCategoryId(cat.id)}
                    style={[styles.chip, selected && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Amount (INR)</Text>
            <TextInput
              style={styles.input}
              value={amountText}
              onChangeText={setAmountText}
              placeholder="e.g. 500"
              keyboardType="decimal-pad"
            />

            <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={expenseDate}
              onChangeText={setExpenseDate}
              placeholder="2026-12-08"
            />

            <Text style={styles.label}>Notes (Optional)</Text>
            <TextInput
              style={styles.input}
              value={description}
              onChangeText={setDescription}
              placeholder="Supplier or bill details"
            />

            <Text style={styles.label}>Receipt URL (Optional)</Text>
            <TextInput
              style={styles.input}
              value={receiptUrl}
              onChangeText={setReceiptUrl}
              placeholder="https://..."
              autoCapitalize="none"
            />

            <PrimaryButton
              title={editing ? 'Update Expense' : 'Save Expense'}
              loading={saving}
              onPress={() => void handleSave()}
            />

            {editing ? (
              <PrimaryButton
                title="Delete Expense (Audit Tracked)"
                variant="danger"
                onPress={() => void handleDelete(editing.id)}
              />
            ) : null}
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  topControls: {
    flexDirection: 'row',
    gap: 8,
    padding: theme.spacing.md,
    paddingBottom: 8,
  },
  searchInput: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 14,
    borderRadius: theme.radius.md,
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  catScroll: { maxHeight: 44 },
  catChipsContent: { paddingHorizontal: theme.spacing.md, gap: 6, alignItems: 'center' },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  chipActive: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: theme.colors.textPrimary },
  chipTextActive: { color: '#FFFFFF' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: theme.spacing.md, gap: 10 },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 6,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: theme.colors.textPrimary },
  emptyBody: { fontSize: 13, color: theme.colors.textSecondary },
  itemCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemLeft: { flex: 1, gap: 2 },
  itemCategory: { fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary },
  itemDesc: { fontSize: 13, color: theme.colors.textSecondary },
  itemDate: { fontSize: 11, color: theme.colors.textSecondary },
  itemAmount: { fontSize: 16, fontWeight: '800', color: theme.colors.error },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(18, 60, 46, 0.45)',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    gap: 10,
  },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: theme.colors.textPrimary },
  label: { fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary, marginTop: 4 },
  modalChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  input: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  errorText: { fontSize: 13, color: theme.colors.error },
});
