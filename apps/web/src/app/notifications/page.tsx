'use client';

import * as React from 'react';
import {
  Bell,
  CheckCheck,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  InAppNotificationDto,
  NotificationChannelDto,
  NotificationChannelType,
  NotificationPreferenceDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface DeliveryItem {
  id: string;
  channelName: string;
  channelType: string;
  eventType: string;
  status: string;
  httpStatus: number | null;
  lastError: string | null;
  createdAt: string;
}

export default function NotificationsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [notifications, setNotifications] = React.useState<InAppNotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [channels, setChannels] = React.useState<NotificationChannelDto[]>([]);
  const [deliveries, setDeliveries] = React.useState<DeliveryItem[]>([]);
  const [prefs, setPrefs] = React.useState<NotificationPreferenceDto | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [secretBanner, setSecretBanner] = React.useState<string | null>(null);

  const [showAddChannel, setShowAddChannel] = React.useState(false);
  const [chType, setChType] = React.useState<NotificationChannelType>(NotificationChannelType.EMAIL);
  const [chName, setChName] = React.useState('');
  const [emailsInput, setEmailsInput] = React.useState('');
  const [webhookUrl, setWebhookUrl] = React.useState('');
  const [telegramToken, setTelegramToken] = React.useState('');
  const [telegramChatId, setTelegramChatId] = React.useState('');
  const [telegramFixture, setTelegramFixture] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const [inbox, chList, prefObj, delRes] = await Promise.all([
        apiRequest<{ notifications: InAppNotificationDto[]; unreadCount: number }>(
          `/organizations/${activeOrganization.id}/notifications?page=1&limit=25`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<NotificationChannelDto[]>(
          `/organizations/${activeOrganization.id}/notification-channels`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<NotificationPreferenceDto>(
          `/organizations/${activeOrganization.id}/notification-preferences`,
          { organizationId: activeOrganization.id },
        ),
        apiRequestWithMeta<DeliveryItem[]>(
          `/organizations/${activeOrganization.id}/notification-deliveries?page=1&limit=20`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setNotifications(inbox.notifications);
      setUnreadCount(inbox.unreadCount);
      setChannels(chList);
      setPrefs(prefObj);
      setDeliveries(delRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load notifications');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleMarkAllRead = async () => {
    if (!activeOrganization) return;
    await apiRequest(
      `/organizations/${activeOrganization.id}/notifications/read-all`,
      { method: 'POST', organizationId: activeOrganization.id },
    );
    await loadAll();
  };

  const handleMarkRead = async (notificationId: string) => {
    if (!activeOrganization) return;
    await apiRequest(
      `/organizations/${activeOrganization.id}/notifications/${notificationId}/read`,
      { method: 'POST', organizationId: activeOrganization.id },
    );
    await loadAll();
  };

  const handleTogglePref = async (
    key: 'emailEnabled' | 'telegramEnabled' | 'webhookEnabled' | 'inAppEnabled',
  ) => {
    if (!activeOrganization || !prefs) return;
    const updated = await apiRequest<NotificationPreferenceDto>(
      `/organizations/${activeOrganization.id}/notification-preferences`,
      {
        method: 'PATCH',
        organizationId: activeOrganization.id,
        body: JSON.stringify({ [key]: !prefs[key] }),
      },
    );
    setPrefs(updated);
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    setSecretBanner(null);

    let payload: Record<string, unknown>;
    if (chType === NotificationChannelType.EMAIL) {
      payload = {
        type: NotificationChannelType.EMAIL,
        name: chName.trim(),
        emails: emailsInput.split(',').map((s) => s.trim()).filter(Boolean),
      };
    } else if (chType === NotificationChannelType.TELEGRAM) {
      payload = {
        type: NotificationChannelType.TELEGRAM,
        name: chName.trim(),
        botToken: telegramToken.trim(),
        chatId: telegramChatId.trim(),
        isTestFixture: telegramFixture,
      };
    } else {
      payload = {
        type: NotificationChannelType.WEBHOOK,
        name: chName.trim(),
        url: webhookUrl.trim(),
      };
    }

    try {
      const created = await apiRequest<{
        channel: NotificationChannelDto;
        rawWebhookSecret?: string;
      }>(`/organizations/${activeOrganization.id}/notification-channels`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify(payload),
      });
      if (created.rawWebhookSecret) {
        setSecretBanner(
          `Webhook signing secret (shown once): ${created.rawWebhookSecret}`,
        );
      }
      setChName('');
      setEmailsInput('');
      setWebhookUrl('');
      setTelegramToken('');
      setTelegramChatId('');
      setShowAddChannel(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create channel');
    }
  };

  const handleTestChannel = async (channelId: string) => {
    if (!activeOrganization) return;
    await apiRequest(
      `/organizations/${activeOrganization.id}/notification-channels/${channelId}/test`,
      { method: 'POST', organizationId: activeOrganization.id },
    );
    await loadAll();
  };

  const handleRotateSecret = async (channelId: string) => {
    if (!activeOrganization) return;
    const res = await apiRequest<{ rawWebhookSecret: string }>(
      `/organizations/${activeOrganization.id}/notification-channels/${channelId}/rotate-secret`,
      { method: 'POST', organizationId: activeOrganization.id },
    );
    setSecretBanner(`Rotated webhook signing secret: ${res.rawWebhookSecret}`);
    await loadAll();
  };

  const handleDeleteChannel = async (channelId: string) => {
    if (!activeOrganization) return;
    await apiRequest(
      `/organizations/${activeOrganization.id}/notification-channels/${channelId}`,
      { method: 'DELETE', organizationId: activeOrganization.id },
    );
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-6 w-6 text-primary" /> Notifications &amp; Delivery Channels
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            In-app notification inbox, channel preferences, Email/Telegram/Signed Webhooks, and delivery logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowAddChannel((v) => !v)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Channel
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {secretBanner && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-mono">
          {secretBanner}
        </div>
      )}

      {showAddChannel && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Configure Notification Channel</CardTitle>
            <CardDescription>
              Bot tokens and signing secrets are encrypted with AES-256-GCM; webhook destinations undergo SSRF checks.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateChannel} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="nc-type">Channel Type</Label>
                <select id="nc-type" value={chType} onChange={(e) => setChType(e.target.value as NotificationChannelType)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  <option value={NotificationChannelType.EMAIL}>EMAIL</option>
                  <option value={NotificationChannelType.TELEGRAM}>TELEGRAM</option>
                  <option value={NotificationChannelType.WEBHOOK}>WEBHOOK (HMAC Signed)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nc-name">Channel Name</Label>
                <Input id="nc-name" required value={chName} onChange={(e) => setChName(e.target.value)} placeholder="On-Call Responders" />
              </div>

              {chType === NotificationChannelType.EMAIL && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="nc-emails">Recipients (comma-separated)</Label>
                  <Input id="nc-emails" required value={emailsInput} onChange={(e) => setEmailsInput(e.target.value)} placeholder="ops@acme.com, sre@acme.com" />
                </div>
              )}

              {chType === NotificationChannelType.WEBHOOK && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="nc-url">HTTPS Webhook Endpoint</Label>
                  <Input id="nc-url" required value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://hooks.acme.com/watchtower" />
                </div>
              )}

              {chType === NotificationChannelType.TELEGRAM && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="nc-tg-token">Bot Token</Label>
                    <Input id="nc-tg-token" type="password" required value={telegramToken} onChange={(e) => setTelegramToken(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="nc-tg-chat">Chat / Channel ID</Label>
                    <Input id="nc-tg-chat" required value={telegramChatId} onChange={(e) => setTelegramChatId(e.target.value)} placeholder="-100123456789" />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <input id="nc-tg-fix" type="checkbox" checked={telegramFixture} onChange={(e) => setTelegramFixture(e.target.checked)} />
                    <Label htmlFor="nc-tg-fix" className="text-xs font-normal">
                      Controlled test fixture mode (verify locally without live Telegram bot credentials)
                    </Label>
                  </div>
                </>
              )}

              <div className="sm:col-span-2 flex gap-2">
                <Button type="submit">Save Channel</Button>
                <Button type="button" variant="ghost" onClick={() => setShowAddChannel(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">In-App Inbox ({unreadCount} unread)</CardTitle>
                <CardDescription>Real-time alerts &amp; escalation notices.</CardDescription>
              </div>
              {unreadCount > 0 && (
                <Button variant="outline" size="sm" onClick={() => void handleMarkAllRead()}>
                  <CheckCheck className="h-4 w-4 mr-1.5" /> Mark All Read
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {notifications.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center">Inbox is empty.</p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`border rounded p-3 space-y-1 ${n.isRead ? 'opacity-75' : 'border-primary/40 bg-primary/5'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{n.title}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">{n.severity}</Badge>
                        {!n.isRead && (
                          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => void handleMarkRead(n.id)}>
                            Mark Read
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-muted-foreground">{n.message}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Delivery Channels ({channels.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {channels.length === 0 ? (
                  <p className="text-muted-foreground">No notification destinations configured yet.</p>
                ) : (
                  channels.map((ch) => (
                    <div key={ch.id} className="border rounded p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          {ch.type === 'WEBHOOK' ? <Webhook className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                          <span className="font-semibold">{ch.name}</span>
                          <Badge variant="outline">{ch.type}</Badge>
                          {ch.lastTestStatus && <Badge variant="secondary">{ch.lastTestStatus}</Badge>}
                        </div>
                        {ch.secretPrefix && (
                          <p className="font-mono text-muted-foreground mt-1">Secret: {ch.secretPrefix}***</p>
                        )}
                      </div>
                      {canWrite && (
                        <div className="flex items-center gap-1">
                          <Button variant="outline" size="sm" onClick={() => void handleTestChannel(ch.id)}>
                            <Send className="h-3.5 w-3.5 mr-1" /> Test
                          </Button>
                          {ch.type === 'WEBHOOK' && (
                            <Button variant="outline" size="sm" onClick={() => void handleRotateSecret(ch.id)}>
                              <KeyRound className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => void handleDeleteChannel(ch.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {prefs && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">My Channel Preferences</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2 text-xs">
                  {(['emailEnabled', 'telegramEnabled', 'webhookEnabled', 'inAppEnabled'] as const).map((key) => (
                    <Button
                      key={key}
                      variant={prefs[key] ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => void handleTogglePref(key)}
                    >
                      {key.replace('Enabled', '').toUpperCase()}: {prefs[key] ? 'ON' : 'OFF'}
                    </Button>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delivery Log History</CardTitle>
        </CardHeader>
        <CardContent className="text-xs">
          {deliveries.length === 0 ? (
            <p className="text-muted-foreground">No notification deliveries logged yet.</p>
          ) : (
            <div className="space-y-1.5">
              {deliveries.map((d) => (
                <div key={d.id} className="flex items-center justify-between border-b pb-1.5">
                  <div>
                    <span className="font-medium">{d.channelName}</span> •{' '}
                    <code className="font-mono">{d.eventType}</code>
                    {d.lastError && <span className="text-destructive ml-2">({d.lastError})</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {d.httpStatus && <span className="font-mono">HTTP {d.httpStatus}</span>}
                    <Badge variant={d.status === 'SENT' ? 'outline' : 'destructive'}>{d.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
