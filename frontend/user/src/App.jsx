import React, { useState, useEffect } from 'react';
import { Button, Input, Spin, message, Collapse, Divider } from 'antd';
import axios from 'axios';

const { Panel } = Collapse;

function App() {
  // 表单状态
  const [formData, setFormData] = useState({
    username: '',
    api_key: '',
    base_url: 'http://localhost:8010/api/v1',
    model: 'qwen3-max',
    data_path: 'C:\\Program Files\\OpenClaw',
    telegram_token: '',
    feishu_app_id: '',
    feishu_app_secret: '',
    dingtalk_app_key: '',
    dingtalk_app_secret: '',
    wecom_corp_id: '',
    wecom_agent_id: '',
    wecom_app_secret: '',
    qq_bot_token: ''
  });
  
  // 其他状态
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [status, setStatus] = useState('');
  const [checkingContainer, setCheckingContainer] = useState(true);

  // 处理表单输入变化
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    
    // 当用户名变化时，检查是否已存在容器
    if (name === 'username' && value) {
      fetchUserContainer(value)
        .then(data => {
          if (data) {
            setResult(data);
            message.info('该用户名已存在容器');
          } else {
            setResult(null);
          }
        });
    }
  };

  // 提交表单
  const handleSubmit = async (e) => {
    e.preventDefault();
    
    // 验证必填字段
    if (!formData.username || !formData.api_key) {
      setError('用户名和API Key为必填项');
      return;
    }

    // 检查是否已存在容器
    const savedUsername = localStorage.getItem('openclaw_username');
    if (savedUsername) {
      message.error('您已经创建过容器，不能再创建新的容器');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setResult(null);
      
      // 保存用户名为本地存储
      localStorage.setItem('openclaw_username', formData.username);
      
      // 发送POST请求创建用户容器
      const response = await axios.post('/api/users', formData);
      setResult(response.data);
      message.success('容器创建成功，正在启动中...');
      
      // 开始轮询检查状态
      startStatusCheck(response.data.username);
    } catch (err) {
      setError(err.response?.data?.detail || '创建容器失败，请检查输入信息');
      message.error('创建容器失败');
      console.error('Error creating container:', err);
    } finally {
      setLoading(false);
    }
  };

  // 轮询检查容器状态
  const startStatusCheck = (username) => {
    setCheckingStatus(true);
    const interval = setInterval(async () => {
      try {
        const response = await axios.get(`/api/users/${username}`);
        setStatus(response.data.status);
        
        if (response.data.status === 'running') {
          clearInterval(interval);
          setCheckingStatus(false);
          message.success('容器已成功启动');
        }
      } catch (err) {
        console.error('Error checking status:', err);
      }
    }, 5000); // 每5秒检查一次
  };

  // 访问容器
  const accessContainer = (url) => {
    window.open(url, '_blank');
  };

  // 复制URL到剪贴板
  const copyUrl = (url) => {
    navigator.clipboard.writeText(url)
      .then(() => message.success('URL已复制到剪贴板'))
      .catch(err => message.error('复制失败'));
  };

  // 删除容器
  const handleDeleteContainer = async (username) => {
    try {
      await axios.delete(`/api/users/${username}`);
      message.success('容器删除成功');
      // 清除本地存储中的用户名
      localStorage.removeItem('openclaw_username');
      // 重置状态，显示创建容器的表单
      setResult(null);
      setFormData(prev => ({
        ...prev,
        username: ''
      }));
    } catch (err) {
      message.error('删除容器失败');
      console.error('Error deleting container:', err);
    }
  };

  // 获取用户容器信息
  const fetchUserContainer = async (username) => {
    try {
      const response = await axios.get(`/api/users/${username}`);
      return response.data;
    } catch (err) {
      return null;
    }
  };

  // 组件挂载时检查是否已存在容器
  useEffect(() => {
    // 从本地存储获取用户名
    const savedUsername = localStorage.getItem('openclaw_username');
    if (savedUsername) {
      // 检查是否已存在容器
      setCheckingContainer(true);
      fetchUserContainer(savedUsername)
        .then(data => {
          if (data) {
            setResult(data);
            setFormData(prev => ({
              ...prev,
              username: data.username
            }));
          } else {
            // 容器不存在，清除本地存储中的用户名，允许用户重新创建
            localStorage.removeItem('openclaw_username');
          }
        })
        .finally(() => {
          setCheckingContainer(false);
        });
    } else {
      setCheckingContainer(false);
    }
  }, []);

  return (
    <div className="container">
      <div className="header">
        <h1>OpenClaw 用户端</h1>
      </div>
      
      {checkingContainer ? (
        <div className="card">
          <div className="spin-container">
            <Spin size="large" />
            <p>检查容器状态中...</p>
          </div>
        </div>
      ) : result ? (
        <div className="card result-card">
          <h3>容器信息</h3>
          <p><strong>用户名:</strong> {result.username}</p>
          <p><strong>端口:</strong> {result.port}</p>
          <p><strong>状态:</strong> 
            {checkingStatus ? (
              <span style={{ color: '#1890ff' }}>检查中...</span>
            ) : status ? (
              status === 'running' ? 
                <span style={{ color: '#52c41a' }}>运行中</span> : 
                <span style={{ color: '#faad14' }}>{status}</span>
            ) : (
              <span style={{ color: '#faad14' }}>{result.status}</span>
            )}
          </p>
          <div className="url">
            <strong>访问URL:</strong> {result.url}
          </div>
          <div className="button-group">
            <Button type="primary" onClick={() => accessContainer(result.url)}>
              立即访问
            </Button>
            <Button onClick={() => copyUrl(result.url)}>
              复制URL
            </Button>
            <Button danger onClick={() => handleDeleteContainer(result.username)}>
              删除容器
            </Button>
          </div>
        </div>
      ) : (
        <div className="card">
          <h2>申请 OpenClaw 容器</h2>
          
          {error && <div className="error-message">{error}</div>}
          
          <form onSubmit={handleSubmit}>
            <div className="form-item">
              <label htmlFor="username">用户名</label>
              <Input
                id="username"
                name="username"
                value={formData.username}
                onChange={handleInputChange}
                placeholder="请输入用户名"
                required
              />
            </div>
            
            <div className="form-item">
              <label htmlFor="api_key">API Key</label>
              <Input
                id="api_key"
                name="api_key"
                value={formData.api_key}
                onChange={handleInputChange}
                placeholder="请输入API Key"
                required
              />
            </div>
            
            <div className="form-item">
              <label htmlFor="base_url">API URL</label>
              <Input
                id="base_url"
                name="base_url"
                value={formData.base_url}
                onChange={handleInputChange}
                placeholder="请输入API URL"
              />
            </div>
            
            <div className="form-item">
              <label htmlFor="model">模型选择</label>
              <Input
                id="model"
                name="model"
                value={formData.model}
                onChange={handleInputChange}
                placeholder="请输入模型名称，默认qwen3-max"
              />
            </div>
            
            <div className="form-item">
              <label htmlFor="data_path">本地数据存放路径</label>
              <Input
                id="data_path"
                name="data_path"
                value={formData.data_path}
                onChange={handleInputChange}
                placeholder="请输入本地数据存放路径，默认 C:\Program Files\OpenClaw"
              />
            </div>
            
            <Collapse className="collapsible-section">
              <Panel header="机器人配置（可选）" key="1">
                <Divider orientation="left">Telegram</Divider>
                <div className="form-item">
                  <label htmlFor="telegram_token">Telegram Bot Token</label>
                  <Input
                    id="telegram_token"
                    name="telegram_token"
                    value={formData.telegram_token}
                    onChange={handleInputChange}
                    placeholder="请输入Telegram Bot Token"
                  />
                </div>
                
                <Divider orientation="left">飞书</Divider>
                <div className="form-item">
                  <label htmlFor="feishu_app_id">App ID</label>
                  <Input
                    id="feishu_app_id"
                    name="feishu_app_id"
                    value={formData.feishu_app_id}
                    onChange={handleInputChange}
                    placeholder="请输入飞书App ID"
                  />
                </div>
                <div className="form-item">
                  <label htmlFor="feishu_app_secret">App Secret</label>
                  <Input
                    id="feishu_app_secret"
                    name="feishu_app_secret"
                    value={formData.feishu_app_secret}
                    onChange={handleInputChange}
                    placeholder="请输入飞书App Secret"
                  />
                </div>
                
                <Divider orientation="left">钉钉</Divider>
                <div className="form-item">
                  <label htmlFor="dingtalk_app_key">App Key</label>
                  <Input
                    id="dingtalk_app_key"
                    name="dingtalk_app_key"
                    value={formData.dingtalk_app_key}
                    onChange={handleInputChange}
                    placeholder="请输入钉钉App Key"
                  />
                </div>
                <div className="form-item">
                  <label htmlFor="dingtalk_app_secret">App Secret</label>
                  <Input
                    id="dingtalk_app_secret"
                    name="dingtalk_app_secret"
                    value={formData.dingtalk_app_secret}
                    onChange={handleInputChange}
                    placeholder="请输入钉钉App Secret"
                  />
                </div>
                
                <Divider orientation="left">企业微信</Divider>
                <div className="form-item">
                  <label htmlFor="wecom_corp_id">Corp ID</label>
                  <Input
                    id="wecom_corp_id"
                    name="wecom_corp_id"
                    value={formData.wecom_corp_id}
                    onChange={handleInputChange}
                    placeholder="请输入企业微信Corp ID"
                  />
                </div>
                <div className="form-item">
                  <label htmlFor="wecom_agent_id">Agent ID</label>
                  <Input
                    id="wecom_agent_id"
                    name="wecom_agent_id"
                    value={formData.wecom_agent_id}
                    onChange={handleInputChange}
                    placeholder="请输入企业微信Agent ID"
                  />
                </div>
                <div className="form-item">
                  <label htmlFor="wecom_app_secret">App Secret</label>
                  <Input
                    id="wecom_app_secret"
                    name="wecom_app_secret"
                    value={formData.wecom_app_secret}
                    onChange={handleInputChange}
                    placeholder="请输入企业微信App Secret"
                  />
                </div>
                
                <Divider orientation="left">QQ</Divider>
                <div className="form-item">
                  <label htmlFor="qq_bot_token">QQ Bot Token</label>
                  <Input
                    id="qq_bot_token"
                    name="qq_bot_token"
                    value={formData.qq_bot_token}
                    onChange={handleInputChange}
                    placeholder="请输入QQ Bot Token"
                  />
                </div>
              </Panel>
            </Collapse>
            
            <div className="submit-button">
              <Button type="primary" htmlType="submit" loading={loading} size="large" block>
                创建容器
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default App;