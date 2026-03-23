import React, { useState, useEffect } from 'react';
import { Table, Button, Spin, message, Modal, Popconfirm } from 'antd';
import axios from 'axios';

function App() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // 获取用户列表
  const fetchUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      // 使用新的GET /users端点获取用户列表
      const response = await axios.get('/api/users');
      setUsers(response.data);
    } catch (err) {
      setError('获取用户列表失败');
      console.error('Error fetching users:', err);
    } finally {
      setLoading(false);
    }
  };

  // 获取单个用户的状态
  const fetchUserStatus = async (username) => {
    try {
      const response = await axios.get(`/api/users/${username}`);
      setUsers(prevUsers => {
        const userToUpdate = prevUsers.find(user => user.username === username);
        if (userToUpdate && userToUpdate.status !== response.data.status) {
          // 只有状态真正变化时才更新
          return prevUsers.map(user =>
            user.username === username ? { ...user, status: response.data.status } : user
          );
        }
        // 状态未变化，返回原数组
        return prevUsers;
      });
    } catch (err) {
      console.error(`Error fetching status for ${username}:`, err);
    }
  };

  // 删除用户
  const deleteUser = async (username) => {
    try {
      await axios.delete(`/api/users/${username}`);
      message.success(`用户 ${username} 删除成功`);
      fetchUsers();
    } catch (err) {
      message.error(`删除用户 ${username} 失败`);
      console.error('Error deleting user:', err);
    }
  };

  // 访问用户容器
  const accessUser = (url) => {
    window.open(url, '_blank');
  };

  // 组件挂载时获取用户列表
  useEffect(() => {
    fetchUsers();
  }, []);

  // 每30秒刷新一次用户状态
  useEffect(() => {
    if (users.length > 0) {
      const interval = setInterval(() => {
        users.forEach(user => {
          fetchUserStatus(user.username);
        });
      }, 30000);
      return () => clearInterval(interval);
    }
  }, [users]);

  // 表格列配置
  const columns = [
    {
      title: '用户名',
      dataIndex: 'username',
      key: 'username',
    },
    {
      title: '端口',
      dataIndex: 'port',
      key: 'port',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status) => {
        const statusMap = {
          running: <span style={{ color: '#52c41a' }}>运行中</span>,
          starting: <span style={{ color: '#faad14' }}>启动中</span>,
          stopped: <span style={{ color: '#ff4d4f' }}>已停止</span>,
          unknown: <span style={{ color: '#1890ff' }}>未知</span>
        };
        return statusMap[status] || status;
      },
    },
    {
      title: '访问URL',
      dataIndex: 'url',
      key: 'url',
      render: (url) => (
        <Button type="link" onClick={() => accessUser(url)}>访问</Button>
      ),
    },
    {
      title: '操作',
      key: 'action',
      render: (_, record) => (
        <div className="action-buttons">
          <Button type="primary" size="small" onClick={() => accessUser(record.url)}>
            访问
          </Button>
          <Popconfirm
            title={`确定要删除用户 ${record.username} 吗？`}
            onConfirm={() => deleteUser(record.username)}
            okText="确定"
            cancelText="取消"
          >
            <Button danger size="small">删除</Button>
          </Popconfirm>
        </div>
      ),
    },
  ];

  return (
    <div className="container">
      <div className="header">
        <h1>OpenClaw 管理端</h1>
      </div>
      <div className="card">
        <h2>用户容器管理</h2>
        {loading ? (
          <div className="spin-container">
            <Spin size="large" />
          </div>
        ) : error ? (
          <div className="error-message">{error}</div>
        ) : (
          <div className="table-container">
            <Table
              columns={columns}
              dataSource={users}
              rowKey="username"
              pagination={{ pageSize: 10 }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default App;