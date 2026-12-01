import {
  Box,
  Button,
  Heading,
  Image,
  Loader,
  Page,
  Text,
} from '@wix/design-system';
import { Delete } from '@wix/wix-ui-icons-common';
import { useActionsDisabled, useHost, useOverrides } from '../../hooks';
import { EmptyHostDataState } from '../EmptyHostDataState/EmptyHostDataState';
import { ArtifactsListTable } from './ArtifactsListTable/ArtifactsListTable';
import manifest from '../../../public/manifest.json';

export function ArtifactsListPage() {
  const { loadHost, message, status } = useHost();
  const {
    clearAllOverrides,
    hasOverrides,
    message: overrideMessage,
    status: overrideStatus,
  } = useOverrides();
  const actionsDisabled = useActionsDisabled();

  return (
    <Page height="100%" minWidth={0}>
      <Page.Header
        title={
          <Box gap="8px" verticalAlign="middle">
            <Image
              src="icons/columbus-main-logo.png"
              transparent
              width="35px"
            />

            <Heading size="medium">
              Columbus
              <Box marginLeft="SP1" inline>
                <Text size="tiny" secondary>
                  v{manifest.version}
                </Text>
              </Box>
            </Heading>
          </Box>
        }
        subtitle={
          <Text size="small" secondary>
            Inspect artifacts and manage runtime overrides.
          </Text>
        }
        actionsBar={
          <Box align="center">
            <Button
              dataHook="clear-all-overrides"
              size="small"
              skin="destructive"
              priority="secondary"
              onClick={() => void clearAllOverrides()}
              prefixIcon={<Delete />}
              disabled={actionsDisabled || !hasOverrides}
            >
              Clear
            </Button>
          </Box>
        }
      />
      <Page.Content>
        {overrideStatus === 'ERROR' && (
          <Box marginBottom="SP2">
            <Text dataHook="overrides-error" role="alert" skin="error">
              {overrideMessage}
            </Text>
          </Box>
        )}
        {status === 'LOADING' && (
          <Box align="center" verticalAlign="middle" paddingTop="80px">
            <Loader dataHook="host-loader" status="loading" />
          </Box>
        )}
        {status === 'ERROR' && (
          <EmptyHostDataState
            message={message}
            onRefresh={() => void loadHost()}
          />
        )}
        {status === 'LOADED' && <ArtifactsListTable />}
      </Page.Content>
    </Page>
  );
}
