'use client';

import * as React from 'react';
import {
  AuthSessionResponseDto,
  OrganizationDto,
  PermissionCode,
  UserDto,
} from '@watchtower/shared';
import { apiRequest } from '@/lib/api-client';

const ACTIVE_ORG_STORAGE_KEY = 'wt_active_org_id';

interface AuthContextValue {
  user: UserDto | null;
  organizations: OrganizationDto[];
  activeOrganization: OrganizationDto | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  setActiveOrganizationId: (organizationId: string) => void;
  setSessionData: (data: AuthSessionResponseDto) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (permission: PermissionCode) => boolean;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<UserDto | null>(null);
  const [organizations, setOrganizations] = React.useState<OrganizationDto[]>([]);
  const [activeOrgId, setActiveOrgId] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);

  const selectBestOrganization = React.useCallback(
    (orgs: OrganizationDto[], preferredId?: string | null): string | null => {
      if (orgs.length === 0) return null;
      const storedId =
        preferredId ??
        (typeof window !== 'undefined'
          ? window.sessionStorage.getItem(ACTIVE_ORG_STORAGE_KEY)
          : null);
      if (storedId && orgs.some((o) => o.id === storedId)) {
        return storedId;
      }
      return orgs[0]?.id ?? null;
    },
    [],
  );

  const refreshProfile = React.useCallback(async () => {
    try {
      const data = await apiRequest<{
        user: UserDto;
        organizations: OrganizationDto[];
      }>('/users/me');
      setUser(data.user);
      setOrganizations(data.organizations);
      setActiveOrgId((prev) => selectBestOrganization(data.organizations, prev));
    } catch {
      setUser(null);
      setOrganizations([]);
      setActiveOrgId(null);
    } finally {
      setIsLoading(false);
    }
  }, [selectBestOrganization]);

  React.useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const setActiveOrganizationId = React.useCallback((organizationId: string) => {
    setActiveOrgId(organizationId);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(ACTIVE_ORG_STORAGE_KEY, organizationId);
    }
  }, []);

  const setSessionData = React.useCallback(
    (data: AuthSessionResponseDto) => {
      setUser(data.user);
      setOrganizations(data.organizations);
      const nextOrgId = selectBestOrganization(
        data.organizations,
        data.activeOrganizationId,
      );
      setActiveOrgId(nextOrgId);
      if (nextOrgId && typeof window !== 'undefined') {
        window.sessionStorage.setItem(ACTIVE_ORG_STORAGE_KEY, nextOrgId);
      }
      setIsLoading(false);
    },
    [selectBestOrganization],
  );

  const logout = React.useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network errors on client clear
    } finally {
      setUser(null);
      setOrganizations([]);
      setActiveOrgId(null);
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
      }
    }
  }, []);

  const activeOrganization = React.useMemo(
    () => organizations.find((o) => o.id === activeOrgId) ?? organizations[0] ?? null,
    [organizations, activeOrgId],
  );

  const hasPermission = React.useCallback(
    (permission: PermissionCode): boolean => {
      if (!activeOrganization) return false;
      return activeOrganization.permissions.includes(permission);
    },
    [activeOrganization],
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      organizations,
      activeOrganization,
      isLoading,
      isAuthenticated: Boolean(user),
      setActiveOrganizationId,
      setSessionData,
      refreshProfile,
      logout,
      hasPermission,
    }),
    [
      user,
      organizations,
      activeOrganization,
      isLoading,
      setActiveOrganizationId,
      setSessionData,
      refreshProfile,
      logout,
      hasPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
