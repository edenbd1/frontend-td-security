import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  createPublicClient, 
  createWalletClient, 
  http, 
  type Hex, 
  encodeFunctionData, 
  getContract, 
  toHex, 
  parseEther 
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import Swal from 'sweetalert2';
import 'sweetalert2/src/sweetalert2.scss';
import { entryPoint07Address } from 'viem/account-abstraction';
import {
  User,
  CreditCard,
  Box,
  Plus,
  Zap,
  Key,
  CheckCircle2,
  AlertCircle,
  Info,
  XCircle,
  Loader2,
  Terminal,
  Cpu,
  Shield,
  UserPlus,
  Copy
} from 'lucide-react';

// ABIs
import MultiOwnerAccountFactoryAbi from './abis/MultiOwnerAccountFactory.json';
import MultiOwnerAccountAbi from './abis/MultiOwnerAccount.json';
import DummyNFTAbi from './abis/DummyNFT.json';
import IEntryPointAbi from './abis/IEntryPoint.json';

// Styles
import './style.css';

// --- CONFIGURATION ---
const FACTORY_ADDRESS = import.meta.env.VITE_FACTORY_ADDRESS as Hex;
const DUMMY_NFT_ADDRESS = import.meta.env.VITE_DUMMY_NFT_ADDRESS as Hex;
const PAYMASTER_ADDRESS = import.meta.env.VITE_PAYMASTER_ADDRESS as Hex;
const ENTRYPOINT_ADDRESS = import.meta.env.VITE_ENTRYPOINT_ADDRESS as Hex;
const SEPOLIA_RPC_URL = import.meta.env.VITE_SEPOLIA_RPC_URL as string;
const PIMLICO_API_KEY = import.meta.env.VITE_PIMLICO_API_KEY || 'demo';

// --- CLIENTS ---
const publicClient = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC_URL) });
const walletClient = createWalletClient({ chain: sepolia, transport: http(SEPOLIA_RPC_URL) });

const owner1 = privateKeyToAccount(`0x${import.meta.env.VITE_OWNER1_PRIVATE_KEY}`);
const owner2 = privateKeyToAccount(`0x${import.meta.env.VITE_OWNER2_PRIVATE_KEY}`);
const sessionKey = privateKeyToAccount(`0x${import.meta.env.VITE_SESSION_KEY_PRIVATE_KEY}`);

// Types
type LogType = 'info' | 'success' | 'warning' | 'error';
interface LogEntry {
  timestamp: string;
  type: LogType;
  message: string;
}

function App() {
  const [accountAddress, setAccountAddress] = useState<Hex | undefined>();
  const [isDeployed, setIsDeployed] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  
  // Dynamic State
  const [owners, setOwners] = useState<string[]>([owner1.address, owner2.address]);
  const [sessionKeyStatus, setSessionKeyStatus] = useState<'Inactive' | 'Active'>('Inactive');
  const [newOwnerAddress, setNewOwnerAddress] = useState<string>('');
  
  // Loading States
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [loadingFund, setLoadingFund] = useState(false);
  const [loadingMint, setLoadingMint] = useState(false);
  const [loadingGrant, setLoadingGrant] = useState(false);
  const [loadingSessionMint, setLoadingSessionMint] = useState(false);
  const [loadingRecovery, setLoadingRecovery] = useState(false);

  // Refs
  const logsEndRef = useRef<HTMLDivElement>(null);
  const hasInitialized = useRef(false);

  const addLog = useCallback((message: any, type: LogType = 'info') => {
    let displayMessage: string;
    if (typeof message === 'object') {
      displayMessage = JSON.stringify(message, (_, value) =>
        typeof value === 'bigint' ? value.toString() : value, 2);
    } else {
      displayMessage = String(message);
    }
    setLogs(prev => [...prev, {
      timestamp: new Date().toLocaleTimeString(),
      type,
      message: displayMessage
    }]);
  }, []);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    const Toast = Swal.mixin({
      toast: true,
      position: 'top-end',
      showConfirmButton: false,
      timer: 1000,
      timerProgressBar: false,
    });
    Toast.fire({ icon: 'success', title: 'Copied!' });
  };

  const checkAccountDeployment = useCallback(async (addr: Hex) => {
    addLog('Checking deployment status...', 'info');
    const bytecode = await publicClient.getBytecode({ address: addr });
    const deployed = bytecode !== undefined && bytecode !== '0x';
    setIsDeployed(deployed);
    if (deployed) {
      addLog('Smart account is deployed!', 'success');
    } else {
      addLog('Smart account not deployed yet.', 'warning');
    }
  }, [addLog]);

  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;

    const init = async () => {
      try {
        const factory = getContract({ 
          address: FACTORY_ADDRESS, 
          abi: MultiOwnerAccountFactoryAbi, 
          client: publicClient 
        });
        
        const addr = await factory.read.getAddress([[owner1.address, owner2.address], owner1.address, 0n]) as Hex;
        setAccountAddress(addr);
        addLog(`Predicted account address: ${addr}`, 'info');
        await checkAccountDeployment(addr);
      } catch (err: any) {
        addLog(`Error initializing: ${err.message}`, 'error');
      }
    };
    init();
  }, [addLog, checkAccountDeployment]);

  // --- CORE LOGIC ---
  const sendUserOperation = async (sender: any, callData: Hex) => {
    if (!accountAddress) return;
    const entryPoint = getContract({ address: ENTRYPOINT_ADDRESS, abi: IEntryPointAbi, client: publicClient });

    try {
      let maxPriorityFeePerGas: bigint;
      let maxFeePerGas: bigint;
      
      try {
        const gasResp = await fetch(`https://api.pimlico.io/v2/sepolia/rpc?apikey=${PIMLICO_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'pimlico_getUserOperationGasPrice', params: [] })
        });
        const gasJson = await gasResp.json();
        if (gasJson.error) throw new Error(gasJson.error.message);
        const result = gasJson.result;
        const tier = result.fast || result.standard || result;
        maxPriorityFeePerGas = BigInt(tier.maxPriorityFeePerGas);
        maxFeePerGas = BigInt(tier.maxFeePerGas);
        addLog(`Gas prices: maxFee=${maxFeePerGas}`, 'info');
      } catch (gasError) {
        addLog(`Pimlico gas failed, using fallback.`, 'warning');
        const gasPrice = await publicClient.getGasPrice();
        maxPriorityFeePerGas = gasPrice;
        maxFeePerGas = gasPrice * 2n;
      }

      const callGasLimit = 100000n;
      const verificationGasLimit = 600000n;
      const preVerificationGas = 100000n;

      const packHighLow128 = (high: bigint, low: bigint): Hex => {
        const h = high & ((1n << 128n) - 1n);
        const l = low & ((1n << 128n) - 1n);
        return toHex((h << 128n) | l, { size: 32 });
      };

      const validationGas = 100000n;
      const postOpGas = 100000n;
      const pmAddr = PAYMASTER_ADDRESS.toLowerCase().replace(/^0x/, '');
      const valHex = toHex(validationGas, { size: 16 });
      const postHex = toHex(postOpGas, { size: 16 });
      
      const paymasterAndDataPacked = (`0x${pmAddr}${valHex.slice(2)}${postHex.slice(2)}`) as Hex;
      
      const rpcPaymaster = PAYMASTER_ADDRESS as Hex;
      const rpcPaymasterValidationGas = toHex(validationGas);
      const rpcPaymasterPostOpGas = toHex(postOpGas);
      const rpcPaymasterData = '0x';

      const nonce = await entryPoint.read.getNonce([accountAddress, 0]) as bigint;
      
      const packedUserOp = {
        sender: accountAddress,
        nonce,
        initCode: '0x' as Hex,
        callData,
        accountGasLimits: packHighLow128(verificationGasLimit, callGasLimit),
        preVerificationGas,
        gasFees: packHighLow128(maxPriorityFeePerGas, maxFeePerGas),
        paymasterAndData: paymasterAndDataPacked,
        signature: '0x' as Hex,
      } as const;

      const code = await publicClient.getBytecode({ address: accountAddress });
      let needsFactory = false;
      let factoryData: Hex | undefined;
      
      if (!code || code === '0x') {
        const createAccountData = encodeFunctionData({
            abi: MultiOwnerAccountFactoryAbi,
            functionName: 'createAccount',
            args: [[owner1.address, owner2.address], owner1.address, 0n]
        });
        (packedUserOp as any).initCode = `${FACTORY_ADDRESS}${createAccountData.slice(2)}` as Hex;
        needsFactory = true;
        factoryData = createAccountData as Hex;
      }

      const userOpHash = await entryPoint.read.getUserOpHash([packedUserOp as any]);
      const signature = await sender.signMessage({ message: { raw: userOpHash } });
      (packedUserOp as any).signature = signature;

      addLog("UserOperation signed. Sending...", 'info');

      const userOpForSend: any = {
        sender: packedUserOp.sender,
        nonce: toHex(nonce),
        callData: packedUserOp.callData,
        callGasLimit: toHex(callGasLimit),
        verificationGasLimit: toHex(verificationGasLimit),
        preVerificationGas: toHex(preVerificationGas),
        maxFeePerGas: toHex(maxFeePerGas),
        maxPriorityFeePerGas: toHex(maxPriorityFeePerGas),
        signature: (packedUserOp as any).signature,
      };

      if (needsFactory) {
        userOpForSend.factory = FACTORY_ADDRESS;
        userOpForSend.factoryData = factoryData!;
      }
      userOpForSend.paymaster = rpcPaymaster;
      userOpForSend.paymasterVerificationGasLimit = rpcPaymasterValidationGas;
      userOpForSend.paymasterPostOpGasLimit = rpcPaymasterPostOpGas;
      userOpForSend.paymasterData = rpcPaymasterData;

      const response = await fetch(`https://api.pimlico.io/v2/sepolia/rpc?apikey=${PIMLICO_API_KEY}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'eth_sendUserOperation',
              params: [userOpForSend, entryPoint07Address]
          })
      });

      const result = await response.json();
      if (result.error) throw new Error(`Bundler error: ${result.error.message}`);

      const userOpHash2 = result.result;
      addLog(`UserOp Sent! Hash: ${userOpHash2}`, 'success');
      addLog("Waiting for confirmation...", 'info');

      let receipt = null;
      let attempts = 0;
      while (!receipt && attempts < 45) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const receiptResponse = await fetch(`https://api.pimlico.io/v2/sepolia/rpc?apikey=${PIMLICO_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'eth_getUserOperationReceipt',
                params: [userOpHash2]
            })
        });
        const receiptResult = await receiptResponse.json();
        if (receiptResult.result) receipt = receiptResult.result;
        attempts++;
      }

      if (receipt) {
        addLog(`Confirmed! Tx: ${receipt.receipt.transactionHash}`, 'success');
        Swal.fire({
            title: 'Success!',
            text: `Transaction Confirmed`,
            icon: 'success',
            timer: 2000,
            showConfirmButton: false
        });
        if (needsFactory) setIsDeployed(true);
      } else {
        addLog("Timeout waiting for receipt.", 'warning');
      }
    } catch (error: any) {
      console.error(error);
      addLog(`Error: ${error.message || error}`, 'error');
      Swal.fire({ title: 'Error', text: error.message || "Unknown error", icon: 'error' });
    }
  };

  // --- ACTIONS ---
  const handleCreateAccount = async () => {
    if (!accountAddress) return;
    setLoadingCreate(true);
    addLog('Creating account directly...', 'info');
    try {
      const factoryContract = getContract({ address: FACTORY_ADDRESS, abi: MultiOwnerAccountFactoryAbi, client: walletClient });
      const tx = await factoryContract.write.createAccount([[owner1.address, owner2.address], owner1.address, 0n], { account: owner1 });
      addLog(`Creation tx sent: ${tx}`, 'info');
      await publicClient.waitForTransactionReceipt({ hash: tx });
      addLog('Account created successfully!', 'success');
      setIsDeployed(true);
    } catch (e: any) {
      addLog(`Error: ${e.message}`, 'error');
    } finally {
      setLoadingCreate(false);
    }
  };

  const handleFundPaymaster = async () => {
    setLoadingFund(true);
    addLog('Funding Paymaster via EntryPoint...', 'info');
    try {
      const entryPoint = getContract({ address: ENTRYPOINT_ADDRESS, abi: IEntryPointAbi, client: walletClient });
      const tx = await entryPoint.write.depositTo([PAYMASTER_ADDRESS], {
          account: owner1,
          value: parseEther('0.05')
      });
      addLog(`Deposit tx sent: ${tx}`, 'info');
      await publicClient.waitForTransactionReceipt({ hash: tx });
      addLog('Paymaster funded successfully!', 'success');
    } catch (e: any) {
      addLog(`Error: ${e.message}`, 'error');
    } finally {
      setLoadingFund(false);
    }
  };

  const handleMintNft = async () => {
    setLoadingMint(true);
    try {
      addLog(`Minting NFT...`, 'info');
      const callData = encodeFunctionData({
        abi: DummyNFTAbi,
        functionName: 'safeMint',
        args: [accountAddress!]
      });
      const accountCallData = encodeFunctionData({
        abi: MultiOwnerAccountAbi,
        functionName: 'execute',
        args: [DUMMY_NFT_ADDRESS, 0n, callData]
      });
      await sendUserOperation(owner1, accountCallData);
    } finally {
      setLoadingMint(false);
    }
  };

  const handleGrantSessionKey = async () => {
    setLoadingGrant(true);
    try {
      addLog('Granting session key...', 'info');
      const validUntil = Math.floor(Date.now() / 1000) + 300; 
      const grantSessionKeyData = encodeFunctionData({
          abi: MultiOwnerAccountAbi,
          functionName: 'grantSessionKey',
          args: [sessionKey.address, validUntil, 5]
      });
      const executeCallData = encodeFunctionData({
          abi: MultiOwnerAccountAbi,
          functionName: 'execute',
          args: [accountAddress!, 0n, grantSessionKeyData]
      });
      await sendUserOperation(owner1, executeCallData);
      setSessionKeyStatus('Active');
      addLog(`Session Key activated for 5 uses.`, 'success');
    } finally {
      setLoadingGrant(false);
    }
  };

  const handleUseSessionKey = async () => {
    setLoadingSessionMint(true);
    try {
      addLog(`Minting with Session Key: ${sessionKey.address}`, 'info');
      const mintCalldata = encodeFunctionData({
          abi: DummyNFTAbi,
          functionName: 'safeMint',
          args: [accountAddress!]
      });
      const executeCalldata = encodeFunctionData({
          abi: MultiOwnerAccountAbi,
          functionName: 'executeBatch',
          args: [[DUMMY_NFT_ADDRESS], [0n], [mintCalldata]]
      });
      await sendUserOperation(sessionKey, executeCalldata);
    } finally {
      setLoadingSessionMint(false);
    }
  };

  const handleSocialRecovery = async () => {
    if (!accountAddress || !newOwnerAddress) {
      Swal.fire({ title: 'Input Needed', text: 'Please enter a valid address', icon: 'warning' });
      return;
    }
    setLoadingRecovery(true);
    addLog(`Initiating Social Recovery via Guardian (${owner1.address})...`, 'info');

    try {
      const accountContract = getContract({ address: accountAddress, abi: MultiOwnerAccountAbi, client: walletClient });
      const tx = await accountContract.write.guardianAddOwner([newOwnerAddress], { account: owner1 });
      
      addLog(`Recovery Tx Sent: ${tx}`, 'info');
      await publicClient.waitForTransactionReceipt({ hash: tx });
      
      const isNowOwner = await accountContract.read.isOwner([newOwnerAddress]);
      if (isNowOwner) {
         addLog(`Verification Passed: Contract confirmed ${newOwnerAddress} is an owner.`, 'success');
         setOwners(prev => [...prev, newOwnerAddress]); // Update UI State
         Swal.fire({ title: 'Recovered!', text: 'New owner added & Verified.', icon: 'success' });
      }

      setNewOwnerAddress('');
    } catch (e: any) {
      console.error(e);
      addLog(`Recovery Failed: ${e.message}`, 'error');
    } finally {
      setLoadingRecovery(false);
    }
  };

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="top-bar">
        <div className="brand">
          <Cpu size={28} className="brand-icon" />
          <div>
            <h1>ERC-4337</h1>
            <span>Smart Account Dashboard</span>
          </div>
        </div>
        <div className="status-pills">
          <div className="pill">
            <div className="dot"></div> Sepolia
          </div>
          <div className={`pill ${isDeployed ? 'deployed' : 'not-deployed'}`}>
            {isDeployed ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
            {isDeployed ? 'Active' : 'Not Deployed'}
          </div>
        </div>
      </header>

      {/* Content Grid */}
      <div className="grid">

        {/* Owners Card */}
        <div className="card">
          <div className="card-header">
            <User size={18} className="icon" />
            <h3>Authorized Owners</h3>
            <span className="count-badge">{owners.length}</span>
          </div>
          {owners.map((owner, index) => (
            <div key={owner} className="address-row">
              <span className="label">
                {index === 0 ? 'Owner 1 (Guardian)' : `Owner ${index + 1}`}
              </span>
              <div className="code-wrapper" onClick={() => copyToClipboard(owner)}>
                <code title={owner}>{owner}</code>
                <Copy size={12} className="copy-icon"/>
              </div>
            </div>
          ))}
        </div>

        {/* Infrastructure Card */}
        <div className="card">
          <div className="card-header">
            <CreditCard size={18} className="icon" />
            <h3>Infrastructure</h3>
          </div>
          <div className="address-row">
            <span className="label">Paymaster</span>
            <div className="code-wrapper" onClick={() => copyToClipboard(PAYMASTER_ADDRESS)}>
               <code title={PAYMASTER_ADDRESS}>{PAYMASTER_ADDRESS}</code>
               <Copy size={12} className="copy-icon"/>
            </div>
          </div>
          <div className="address-row">
            <span className="label">Smart Account</span>
            <div className="code-wrapper" onClick={() => accountAddress && copyToClipboard(accountAddress)}>
              <code className={accountAddress ? 'highlight' : ''} title={accountAddress}>
                {accountAddress || 'Computing...'}
              </code>
              {accountAddress && <Copy size={12} className="copy-icon"/>}
            </div>
          </div>
        </div>

        {/* Session Key */}
        <div className="card span-2">
          <div className="card-header">
            <Key size={18} className="icon" />
            <h3>Session Key</h3>
            <span className={`status-tag ${sessionKeyStatus === 'Active' ? 'active' : ''}`}>
               {sessionKeyStatus}
            </span>
          </div>
          <div className="address-row">
             <span className="label">Session Key Address</span>
             <div className="code-wrapper" onClick={() => copyToClipboard(sessionKey.address)}>
               <code title={sessionKey.address}>{sessionKey.address}</code>
               <Copy size={12} className="copy-icon"/>
            </div>
          </div>
        </div>

        {/* Social Recovery */}
        <div className="card span-2">
          <div className="card-header">
            <Shield size={18} className="icon-alt" />
            <h3>Social Recovery</h3>
          </div>
          <div className="recovery-content">
            <p className="description">
              Lost access to your keys? The designated Guardian can restore access by adding a new owner address below.
            </p>
            <div className="recovery-input-group">
              <input
                type="text"
                placeholder="Enter new owner address (0x...)"
                value={newOwnerAddress}
                onChange={(e) => setNewOwnerAddress(e.target.value)}
                disabled={!isDeployed || loadingRecovery}
                className="input-field"
              />
              <button
                className="action-btn primary"
                onClick={handleSocialRecovery}
                disabled={!isDeployed || loadingRecovery || !newOwnerAddress}
                style={{ whiteSpace: 'nowrap', flexDirection: 'row' }}
              >
                {loadingRecovery ? <Loader2 className="spin" size={18} /> : <UserPlus size={18} />}
                <span>Recover</span>
              </button>
            </div>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="card span-2">
          <div className="card-header">
            <Zap size={18} className="icon" />
            <h3>Quick Actions</h3>
          </div>
          <div className="actions-grid">
            <button
              className={`action-btn ${isDeployed ? 'success' : 'primary'}`}
              onClick={handleCreateAccount}
              disabled={isDeployed || !accountAddress || loadingCreate}
            >
              {loadingCreate ? <Loader2 className="spin" /> : isDeployed ? <CheckCircle2 /> : <Plus />}
              <span>{isDeployed ? 'Deployed' : 'Create Account'}</span>
            </button>
            <button className="action-btn warning" onClick={handleFundPaymaster} disabled={loadingFund}>
              {loadingFund ? <Loader2 className="spin" /> : <CreditCard />}
              <span>Fund Paymaster</span>
            </button>
            <button className="action-btn secondary" onClick={handleMintNft} disabled={!accountAddress || loadingMint}>
              {loadingMint ? <Loader2 className="spin" /> : <Box />}
              <span>Mint NFT</span>
            </button>
            <button className="action-btn secondary" onClick={handleGrantSessionKey} disabled={!isDeployed || loadingGrant}>
               {loadingGrant ? <Loader2 className="spin" /> : <Key />}
               <span>Grant Session Key</span>
            </button>
            <button className={`action-btn ${sessionKeyStatus === 'Active' ? 'success-outline' : 'secondary'}`} onClick={handleUseSessionKey} disabled={sessionKeyStatus !== 'Active' || loadingSessionMint}>
               {loadingSessionMint ? <Loader2 className="spin" /> : <Terminal />}
               <span>Use Session Key</span>
            </button>
          </div>
        </div>

        {/* Logs */}
        <div className="card span-2">
          <div className="card-header">
            <Terminal size={18} className="icon" />
            <h3>Transaction Logs</h3>
          </div>
          <div className="logs-container">
            {logs.length === 0 && (
              <div className="empty-state">
                <Info size={16} />
                <span>Waiting for transactions...</span>
              </div>
            )}
            {logs.map((log, index) => (
              <div key={index} className={`log-row ${log.type}`}>
                <span className="timestamp">{log.timestamp}</span>
                <span className="icon">
                  {log.type === 'success' ? <CheckCircle2 size={14} /> :
                   log.type === 'warning' ? <AlertCircle size={14} /> :
                   log.type === 'error' ? <XCircle size={14} /> :
                   <Info size={14} />}
                </span>
                <span className="message">{log.message}</span>
              </div>
            ))}
            <div ref={logsEndRef} />
          </div>
        </div>

      </div>
    </div>
  );
}
export default App;