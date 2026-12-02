/**
 * StatementHeaderConfigForm — GETs /business/settings, lets the user edit the
 * 5 StatementHeader fields and the marketing allowance, and PUTs them.
 * Appears on the Statements page.
 *
 * The stored header and allowance are snapshotted into each statement at
 * generation time, so editing them only affects future statements (BRD REQ-020,
 * REQ-044).
 */
import {
  Card,
  Stack,
  TextInput,
  Textarea,
  Button,
  Title,
  Group,
  Alert,
  Loader,
  Center,
  Switch,
  NumberInput,
  Text,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCheck } from '@tabler/icons-react';
import { useEffect } from 'react';
import { api } from '../../lib/api';
import type { MarketingAllowanceSettings, StatementHeader } from '../../../../shared/types';
import { DEFAULT_STATEMENT_NOTES } from '../../../../shared/utils/businessStatementCalc';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

interface SettingsFormValues extends StatementHeader {
  marketingEnabled: boolean;
  monthlyAllowance: number | string;
  startMonth: string;
}

interface SavePayload {
  header: StatementHeader;
  marketing: MarketingAllowanceSettings | null;
}

function toPayload(values: SettingsFormValues): SavePayload {
  const { marketingEnabled, monthlyAllowance, startMonth, ...header } = values;
  return {
    header,
    marketing: marketingEnabled
      ? { monthlyAllowance: Number(monthlyAllowance), startMonth }
      : null,
  };
}

export function StatementHeaderConfigForm() {
  const queryClient = useQueryClient();

  const form = useForm<SettingsFormValues>({
    initialValues: {
      businessName: '',
      businessAddress: '',
      clientName: '',
      clientCompany: '',
      clientAddress: '',
      notes: DEFAULT_STATEMENT_NOTES,
      marketingEnabled: false,
      monthlyAllowance: 500,
      startMonth: '',
    },
    validate: {
      monthlyAllowance: (v, values) =>
        values.marketingEnabled && (v === '' || Number(v) < 0) ? 'Enter an amount of $0 or more' : null,
      startMonth: (v, values) =>
        values.marketingEnabled && !MONTH_PATTERN.test(v) ? 'Use YYYY-MM, e.g. 2026-11' : null,
    },
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['businessSettings'],
    queryFn: () => api.getBusinessSettings(),
  });

  // Populate form once data arrives. When notes were never saved (undefined),
  // fall back to the default so a fresh workspace shows the standard footer.
  useEffect(() => {
    if (data?.header) {
      form.setValues({
        ...data.header,
        notes: data.header.notes ?? DEFAULT_STATEMENT_NOTES,
        marketingEnabled: data.marketing !== null,
        monthlyAllowance: data.marketing?.monthlyAllowance ?? 500,
        startMonth: data.marketing?.startMonth ?? '',
      });
    }
    // Only run when data changes; suppressing the form dep is intentional
    // (form.setValues is stable, but form object changes on each render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: ({ header, marketing }: SavePayload) => api.updateBusinessSettings(header, marketing),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['businessSettings'] });
      notifications.show({
        title: 'Settings Saved',
        message: 'Statement settings updated. Future statements will use these values.',
        color: 'green',
        icon: <IconCheck size={16} />,
      });
    },
    onError: (err: unknown) => {
      notifications.show({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Could not save settings',
        color: 'red',
      });
    },
  });

  if (isLoading) {
    return (
      <Center py="xl">
        <Loader size="sm" />
      </Center>
    );
  }

  if (error) {
    return (
      <Alert color="red" icon={<IconAlertTriangle size={16} />}>
        Failed to load settings:{' '}
        {error instanceof Error ? error.message : 'Unknown error'}
      </Alert>
    );
  }

  return (
    <Card withBorder padding="lg" radius="md">
      <form onSubmit={form.onSubmit((values) => saveMutation.mutate(toPayload(values)))}>
        <Stack gap="md">
          <Title order={3}>Statement Settings</Title>

          <TextInput
            label="Business Name"
            placeholder="OoT Publishing LLC"
            required
            {...form.getInputProps('businessName')}
          />
          <Textarea
            label="Business Address"
            placeholder="123 Main Street&#10;City, State 00000"
            rows={2}
            {...form.getInputProps('businessAddress')}
          />

          <TextInput
            label="Client Name"
            placeholder="Jane Smith"
            required
            {...form.getInputProps('clientName')}
          />
          <TextInput
            label="Client Company"
            placeholder="Smith Publishing Group (optional)"
            {...form.getInputProps('clientCompany')}
          />
          <Textarea
            label="Client Address"
            placeholder="456 Client Ave&#10;City, State 00000"
            rows={2}
            {...form.getInputProps('clientAddress')}
          />

          <Textarea
            label="Statement Notes"
            description="Footer shown at the bottom of every statement. Edit freely; leave blank to omit."
            autosize
            minRows={3}
            maxRows={8}
            {...form.getInputProps('notes')}
          />

          <Stack gap="xs">
            <Switch
              label="Bill marketing above a monthly allowance"
              description="Statements show the month's Marketing spend and the allowance, and bill anything above it under Other Fees & Charges."
              {...form.getInputProps('marketingEnabled', { type: 'checkbox' })}
            />
            {form.values.marketingEnabled && (
              <Group grow align="flex-start">
                <NumberInput
                  label="Monthly allowance"
                  prefix="$"
                  min={0}
                  decimalScale={2}
                  thousandSeparator=","
                  {...form.getInputProps('monthlyAllowance')}
                />
                <TextInput
                  label="First month billed"
                  placeholder="2026-11"
                  description="Earlier months stay overhead"
                  {...form.getInputProps('startMonth')}
                />
              </Group>
            )}
            {form.values.marketingEnabled && (
              <Text size="xs" c="dimmed">
                Only transactions in the Marketing category (under Overhead) count.
              </Text>
            )}
          </Stack>

          <Group justify="flex-end">
            <Button type="submit" loading={saveMutation.isPending}>
              Save Settings
            </Button>
          </Group>
        </Stack>
      </form>
    </Card>
  );
}
